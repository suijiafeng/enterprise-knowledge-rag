package dev.zhiku.platform;

import dev.zhiku.chat.ChatModel;
import dev.zhiku.document.BusinessSettings;
import dev.zhiku.embedding.EmbeddingProvider;
import dev.zhiku.ingestion.IngestionSettings;
import dev.zhiku.retrieval.RetrievalSettings;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.env.Environment;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** 公开、非敏感的能力摘要：不含密钥、URL、业务数据计数或身份。 */
@RestController
public class StatusController {
  private final ObjectProvider<ChatModel> chat;
  private final ObjectProvider<EmbeddingProvider> embeddings;
  private final BusinessSettings business;
  private final IngestionSettings ingestion;
  private final boolean production;
  private final RetrievalSettings retrieval;

  private final boolean demo;
  private final boolean requireApproval;
  private final String demoPassword;

  public StatusController(ObjectProvider<ChatModel> chat, ObjectProvider<EmbeddingProvider> embeddings,
      BusinessSettings business, IngestionSettings ingestion, Environment env, RetrievalSettings retrieval,
      @org.springframework.beans.factory.annotation.Value("${zhiku.demo.accounts:false}") boolean demo,
      @org.springframework.beans.factory.annotation.Value("${zhiku.demo.password:}") String demoPassword,
      @org.springframework.beans.factory.annotation.Value("${zhiku.document.require-approval:false}") boolean requireApproval) {
    this.requireApproval = requireApproval;
    this.production = env.matchesProfiles("prod");
    this.retrieval = retrieval;
    this.demo = demo && env.matchesProfiles("dev") && !production;
    this.demoPassword = demoPassword;
    this.chat = chat;
    this.embeddings = embeddings;
    this.business = business;
    this.ingestion = ingestion;
  }

  @GetMapping("/api/status")
  public Map<String, Object> status() {
    var chatModel = chat.getIfAvailable();
    var embedding = embeddings.getIfAvailable();
    var body = new LinkedHashMap<String, Object>();
    body.put("name", "知库");
    body.put("stage", production ? "production" : "development");
    body.put("prdVersion", "0.3");
    body.put("modelEnabled", chatModel != null);
    body.put("chatModel", chatModel == null ? null : chatModel.model());
    body.put("embeddingModel", embedding == null ? null : embedding.model());
    body.put("retrieval", retrieval.hybrid() ? "hybrid" : "vector");
    body.put("businessTimeZone", business.timeZone().getId());
    body.put("maxUploadBytes", ingestion.maxBytes());
    // 发布前是否需要单独「批准」；为 false 时管理端可以上传后一步发布。
    body.put("requireApproval", requireApproval);
    body.put("uploadFormats", java.util.List.of(".md", ".markdown", ".txt", ".pdf", ".docx"));
    // 只有 dev 配置写入了演示账号时才公开它们的登录信息，方便本地体验；生产永远为 null。
    body.put("demoLogin", demo ? Map.of("usernames", java.util.List.of("admin", "operator", "employee"), "password", demoPassword) : null);
    return body;
  }
}
