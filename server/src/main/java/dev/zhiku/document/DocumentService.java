package dev.zhiku.document;

import static dev.zhiku.auth.KnowledgeBaseAction.ASK_AND_CITE;
import static dev.zhiku.auth.KnowledgeBaseAction.MANAGE_DOCUMENTS;

import dev.zhiku.audit.AuditLog;
import dev.zhiku.auth.AccessScope;
import dev.zhiku.document.DocumentRepository.VersionRow;
import dev.zhiku.document.DocumentViews.DocumentView;
import dev.zhiku.document.DocumentViews.EligibilityView;
import dev.zhiku.knowledgebase.KnowledgeBaseAccess;
import dev.zhiku.platform.ApiException;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DocumentService {
  private final KnowledgeBaseAccess access;
  private final DocumentRepository repository;
  private final BusinessSettings business;
  private final AuditLog audit;

  /** 是否要求先「批准」再「发布」。默认关闭：发布即视为由发布人批准，上传后可一步发布。 */
  private final boolean requireApproval;

  public DocumentService(KnowledgeBaseAccess access, DocumentRepository repository, BusinessSettings business, AuditLog audit,
      @org.springframework.beans.factory.annotation.Value("${zhiku.document.require-approval:false}") boolean requireApproval) {
    this.requireApproval = requireApproval;
    this.access = access;
    this.repository = repository;
    this.business = business;
    this.audit = audit;
  }

  @Transactional(readOnly = true)
  public List<DocumentView> list(UUID kbId) {
    access.require(kbId, ASK_AND_CITE);
    return repository.documentsIn(kbId);
  }

  @Transactional
  public UUID createDocument(UUID kbId, String title, UUID requestId) {
    var scope = access.require(kbId, MANAGE_DOCUMENTS);
    var id = UUID.randomUUID();
    if (!repository.insertDocument(id, kbId, title, scope.userId(), requestId)) {
      return repository.createdDocument(kbId, title, scope.userId(), requestId)
          .orElseThrow(() -> ApiException.conflict("Document request no longer matches"));
    }
    audit.record(scope, "DOCUMENT_CREATE", "document:" + id, "OK", Map.of("kb", kbId.toString()));
    return id;
  }

  /** 创建版本元数据。内容单独附加，并由导入任务建立索引。 */
  @Transactional
  public UUID createVersion(UUID kbId, UUID documentId, String label, LocalDate from, LocalDate until) {
    return createVersion(kbId, documentId, label, from, until, null);
  }

  @Transactional
  public UUID createVersion(UUID kbId, UUID documentId, String label, LocalDate from, LocalDate until, UUID requestId) {
    var scope = access.require(kbId, MANAGE_DOCUMENTS);
    requireDocument(kbId, documentId);
    // 与删除互斥：持有文档的共享锁直到提交，已提交的删除不会被随后的版本写入绕过。
    if (!repository.lockLiveDocument(documentId)) throw ApiException.forbidden();
    var start = business.startOf(from);
    var end = until == null ? null : business.startOf(until);
    if (end != null && !end.isAfter(start)) throw ApiException.unprocessable("effectiveUntil must be after effectiveFrom");
    var id = UUID.randomUUID();
    if (!repository.insertVersion(id, documentId, label, start, end, scope.userId(), requestId)) {
      return repository.createdVersion(documentId, label, start, end, scope.userId(), requestId)
          .orElseThrow(() -> ApiException.conflict("Version label or request already exists"));
    }
    audit.record(scope, "VERSION_CREATE", "version:" + id, "OK", Map.of("document", documentId.toString(), "label", label));
    return id;
  }

  @Transactional
  public void approve(UUID kbId, UUID documentId, UUID versionId) {
    transition(kbId, documentId, versionId, "VERSION_APPROVE", (scope) -> repository.approve(versionId, scope.userId()));
  }

  public boolean requireApproval() {
    return requireApproval;
  }

  /** 不要求审批时，发布前由发布人一并批准（同一事务、同一审计记录里注明 autoApproved）。 */
  @Transactional
  public void publish(UUID kbId, UUID documentId, UUID versionId, UUID requestId) {
    var autoApproved = new boolean[1];
    transition(kbId, documentId, versionId, "VERSION_PUBLISH", (scope) -> {
      if (!requireApproval) autoApproved[0] = repository.approve(versionId, scope.userId()) == 1;
      return repository.publish(versionId, scope.userId(), requestId);
    }, () -> autoApproved[0] ? Map.of("autoApproved", true) : Map.of(), requestId);
  }

  @Transactional
  public void withdraw(UUID kbId, UUID documentId, UUID versionId) {
    transition(kbId, documentId, versionId, "VERSION_WITHDRAW", (scope) -> repository.withdraw(versionId));
  }

  /**
   * 删除会立即停止所有读取（已删除文档的版本绝不会被选中）；内容、chunk 和向量
   * 稍后由 {@link DocumentCleanupWorker} 删除。再次删除会重新排队一次永久失败的清理。
   */
  @Transactional
  public void delete(UUID kbId, UUID documentId) {
    var scope = access.require(kbId, MANAGE_DOCUMENTS);
    if (repository.documentInKnowledgeBase(documentId, kbId)) {
      if (repository.markDeleted(documentId, scope.userId()) == 1) {
        audit.record(scope, "DOCUMENT_DELETE", "document:" + documentId, "OK", Map.of("kb", kbId.toString()));
      }
    } else if (repository.deletedDocumentInKnowledgeBase(documentId, kbId)) {
      if (repository.retryCleanup(documentId, kbId) == 1) {
        audit.record(scope, "DOCUMENT_CLEANUP_RETRY", "document:" + documentId, "OK", Map.of("kb", kbId.toString()));
      }
    } else {
      throw ApiException.forbidden();
    }
  }

  /** 某一时间点上每个文档的结果；调用方的授权在策略内部重新检查。 */
  @Transactional(readOnly = true)
  public List<EligibilityView> eligibility(UUID kbId, Instant at) {
    var scope = access.require(kbId, ASK_AND_CITE);
    return evaluate(scope, repository.versionsIn(kbId), at);
  }

  /** 知识库中有效的版本 id，供检索使用。 */
  public List<UUID> eligibleVersionIds(AccessScope scope, UUID kbId, Instant at) {
    return evaluate(scope, repository.versionsIn(kbId), at).stream()
        .filter(e -> e.outcome() == VersionEligibility.Outcome.ELIGIBLE).map(EligibilityView::versionId).toList();
  }

  static List<EligibilityView> evaluate(AccessScope scope, List<VersionRow> rows, Instant at) {
    var byDocument = new LinkedHashMap<UUID, List<VersionRow>>();
    rows.forEach(r -> byDocument.computeIfAbsent(r.documentId(), k -> new ArrayList<>()).add(r));
    return byDocument.values().stream().map(versions -> {
      var selection = VersionEligibility.select(scope, versions.stream().map(VersionRow::toPolicy).toList(), at);
      var first = versions.getFirst();
      return new EligibilityView(first.documentId(), first.documentTitle(), selection.outcome(),
          selection.version() == null ? null : selection.version().id());
    }).toList();
  }

  private void requireDocument(UUID kbId, UUID documentId) {
    if (!repository.documentInKnowledgeBase(documentId, kbId)) throw ApiException.forbidden();
  }

  private void transition(UUID kbId, UUID documentId, UUID versionId, String action, java.util.function.ToIntFunction<AccessScope> change) {
    transition(kbId, documentId, versionId, action, change, Map::of, null);
  }

  private void transition(UUID kbId, UUID documentId, UUID versionId, String action, java.util.function.ToIntFunction<AccessScope> change,
      java.util.function.Supplier<Map<String, Object>> detail, UUID publicationRequestId) {
    var scope = access.require(kbId, MANAGE_DOCUMENTS);
    if (repository.findVersion(kbId, documentId, versionId).isEmpty()) throw ApiException.forbidden();
    if (!repository.lockLiveDocument(documentId)) throw ApiException.forbidden();
    if (change.applyAsInt(scope) != 1) {
      if (publicationRequestId != null && repository.alreadyPublished(versionId, scope.userId(), publicationRequestId)) return;
      throw ApiException.conflict(requireApproval && "VERSION_PUBLISH".equals(action)
          ? "Version must be approved before publishing" : "Version state does not allow this transition");
    }
    audit.record(scope, action, "version:" + versionId, "OK", detail.get());
  }
}
