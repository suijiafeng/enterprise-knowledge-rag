package dev.zhiku.platform;

import static org.assertj.core.api.Assertions.assertThat;

import dev.zhiku.document.BusinessSettings;
import dev.zhiku.ingestion.IngestionSettings;
import dev.zhiku.retrieval.RetrievalSettings;
import java.time.Duration;
import java.time.ZoneId;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.mock.env.MockEnvironment;

class StatusControllerTest {
  private Map<String, Object> status(String profile) {
    try (var context = new AnnotationConfigApplicationContext()) {
      var env = new MockEnvironment().withProperty("zhiku.demo.accounts", "true")
          .withProperty("zhiku.demo.password", "example-for-test");
      env.setActiveProfiles(profile);
      context.setEnvironment(env);
      context.registerBean(BusinessSettings.class, () -> new BusinessSettings(ZoneId.of("Asia/Shanghai")));
      context.registerBean(RetrievalSettings.class, () -> new RetrievalSettings(8, 30));
      context.registerBean(IngestionSettings.class,
          () -> new IngestionSettings(1024, 100, 0, 20, 60, 3, false, Duration.ofSeconds(2), 1));
      context.register(StatusController.class);
      context.refresh();
      return context.getBean(StatusController.class).status();
    }
  }

  @Test
  void productionDoesNotReportDevelopmentOrAdvertiseDemoAccounts() {
    assertThat(status("prod")).containsEntry("stage", "production").containsEntry("demoLogin", null);
    assertThat(status("staging")).containsEntry("demoLogin", null);
  }

  @Test
  void reportsConfiguredRetrievalInsteadOfGuessingTheSearchPlan() {
    assertThat(status("prod")).containsEntry("retrieval", "hybrid");
  }

  @Test
  void developerPreviewStillSupportsLocalAccounts() {
    assertThat(status("dev")).containsEntry("stage", "development").hasEntrySatisfying("demoLogin",
        login -> assertThat(login).isNotNull());
  }
}
