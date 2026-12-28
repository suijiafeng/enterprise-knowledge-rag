package dev.zhiku.ingestion;

import static dev.zhiku.auth.KnowledgeBaseAction.MANAGE_DOCUMENTS;

import dev.zhiku.audit.AuditLog;
import dev.zhiku.embedding.EmbeddingProvider;
import dev.zhiku.embedding.EmbeddingVectors;
import dev.zhiku.ingestion.TextChunker.Chunk;
import dev.zhiku.knowledgebase.KnowledgeBaseAccess;
import dev.zhiku.platform.ApiException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 在线改切块：保存后整版替换并用当前 embedding 模型重写向量，立刻参与检索。 */
@Service
public class ChunkEditService {
  public static final int MAX_TEXT = 8000;

  public record ChunkView(UUID id, int seq, int startOffset, int endOffset, String text) {}

  public record Draft(String text, int startOffset, int endOffset) {}

  private final KnowledgeBaseAccess access;
  private final IngestionRepository repository;
  private final IngestionSettings settings;
  private final ObjectProvider<EmbeddingProvider> embeddings;
  private final AuditLog audit;

  public ChunkEditService(KnowledgeBaseAccess access, IngestionRepository repository, IngestionSettings settings,
      ObjectProvider<EmbeddingProvider> embeddings, AuditLog audit) {
    this.access = access;
    this.repository = repository;
    this.settings = settings;
    this.embeddings = embeddings;
    this.audit = audit;
  }

  @Transactional(readOnly = true)
  public List<ChunkView> list(UUID kbId, UUID documentId, UUID versionId) {
    access.require(kbId, MANAGE_DOCUMENTS);
    gate(kbId, documentId, versionId);
    return views(versionId);
  }

  @Transactional
  public List<ChunkView> replace(UUID kbId, UUID documentId, UUID versionId, List<Draft> drafts) {
    var scope = access.require(kbId, MANAGE_DOCUMENTS);
    var gate = gate(kbId, documentId, versionId);
    if (gate.withdrawn() || gate.deleted()) throw ApiException.unprocessable("Withdrawn or deleted sources cannot be rechunked");
    if (drafts == null || drafts.isEmpty()) throw ApiException.unprocessable("At least one chunk is required");
    if (drafts.size() > settings.maxChunks()) throw ApiException.unprocessable("Too many chunks");
    var blob = gate.blob();
    if (blob == null) throw ApiException.unprocessable("Source file is missing");
    String source;
    try {
      source = TextChunker.normalize(DocumentText.extract(blob.mediaType(), blob.content()));
    } catch (DocumentText.UnreadableException e) {
      throw ApiException.unprocessable("Source file could not be read");
    }
    var chunks = sourceChunks(drafts, source);
    var provider = embeddings.getIfAvailable();
    if (provider == null) throw ApiException.unavailable("Embedding model is not configured");
    var title = repository.documentTitle(versionId);
    var vectors = provider.embed(chunks.stream().map(c -> ChunkContext.embedText(title, c.path(), c.text())).toList());
    int dimension = EmbeddingVectors.validate(vectors, chunks.size());
    if (!repository.lockForWrite(documentId, versionId, false)) throw ApiException.conflict("Source is no longer editable");
    var ids = repository.replaceChunks(versionId, chunks, title);
    repository.insertEmbeddings(ids, vectors, provider.model(), dimension);
    audit.record(scope, "CHUNK_EDIT", "version:" + versionId, "OK", Map.of("chunks", chunks.size()));
    return views(versionId);
  }

  /** 允许切块重叠和段落间空白，但不能通过删块移除原文中的限定条款。 */
  static List<Chunk> sourceChunks(List<Draft> drafts, String source) {
    var chunks = new ArrayList<Chunk>();
    var covered = new java.util.BitSet(source.length());
    for (var draft : drafts) {
      var chunk = sourceChunk(chunks.size(), draft, source);
      covered.set(chunk.start(), chunk.end());
      chunks.add(chunk);
    }
    for (int i = covered.nextClearBit(0); i < source.length(); i = covered.nextClearBit(i + 1)) {
      if (!Character.isWhitespace(source.charAt(i))) throw ApiException.unprocessable("Chunks must cover the whole source");
    }
    return chunks;
  }

  /** 所有版本只索引原文，避免在审核前写入改编文字、审核后继续使用。合并段落时允许空白差异。 */
  static Chunk sourceChunk(int seq, Draft draft, String source) {
    if (draft == null || draft.text() == null || draft.text().isBlank() || draft.text().length() > MAX_TEXT) {
      throw ApiException.unprocessable("Chunk text must be 1 to " + MAX_TEXT + " characters");
    }
    int start = draft.startOffset(), end = draft.endOffset();
    if (start < 0 || end <= start || end > source.length() || end - start > MAX_TEXT
        || Character.isLowSurrogate(source.charAt(start)) || Character.isHighSurrogate(source.charAt(end - 1))) {
      throw ApiException.unprocessable("Chunk offsets must stay inside the source text");
    }
    String original = source.substring(start, end);
    if (!original.equals(draft.text())
        && !original.replaceAll("\\p{javaWhitespace}+", " ").equals(draft.text().replaceAll("\\p{javaWhitespace}+", " "))) {
      throw ApiException.unprocessable("Chunk text must match the original source");
    }
    return new Chunk(seq, start, end, null, original);
  }

  private IngestionRepository.VersionGate gate(UUID kbId, UUID documentId, UUID versionId) {
    return repository.versionGate(kbId, documentId, versionId).orElseThrow(ApiException::notFound);
  }

  private List<ChunkView> views(UUID versionId) {
    return repository.chunks(versionId).stream()
        .map(chunk -> new ChunkView(chunk.id(), chunk.seq(), chunk.startOffset(), chunk.endOffset(), chunk.text()))
        .toList();
  }
}
