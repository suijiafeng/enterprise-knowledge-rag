package dev.zhiku.ingestion;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import dev.zhiku.ingestion.ChunkEditService.Draft;
import dev.zhiku.platform.ApiException;
import org.junit.jupiter.api.Test;

class ChunkSourceTest {
  @Test
  void rejectsRewrittenOrMisplacedTextEvenWithinBounds() {
    String source = "甲乙丙丁";
    for (var draft : new Draft[] {new Draft("甲戊", 0, 2), new Draft("甲乙", 2, 4), new Draft("甲乙", 0, 5)}) {
      assertThatThrownBy(() -> ChunkEditService.sourceChunk(0, draft, source)).isInstanceOf(ApiException.class);
    }
  }

  @Test
  void mergedParagraphsAreAlwaysIndexedFromTheOriginalSource() {
    String source = "甲\n\n乙";
    var chunk = ChunkEditService.sourceChunk(0, new Draft("甲\n乙", 0, 4), source);
    assertThat(chunk.text()).isEqualTo(source);
    assertThatThrownBy(() -> ChunkEditService.sourceChunk(0, new Draft("甲\n乙", 0, 4), "甲丙丁乙"))
        .isInstanceOf(ApiException.class);
  }
}
