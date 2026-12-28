package dev.zhiku.auth;

import static dev.zhiku.auth.KnowledgeBaseAction.ASK_AND_CITE;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;

class StreamSessionTest {
  @Test
  void streamRequiresTheSameActiveSessionAndAnOriginallyGrantedRole() {
    var accounts = mock(AccountRepository.class);
    var settings = new JwtSettings(null, null, null, null, null, false, true);
    var sessions = new AccountSessions(accounts, null, settings, null, mock(PasswordEncoder.class));
    UUID user = UUID.randomUUID(), company = UUID.randomUUID(), sid = UUID.randomUUID();
    var scope = new AccessScope(company, user, Set.of(UUID.randomUUID()), Set.of(Role.EMPLOYEE), sid);
    when(accounts.active(user, sid)).thenReturn(Optional.of(new AccountRepository.ActiveSession(sid, user, company, scope.roles())))
        .thenReturn(Optional.of(new AccountRepository.ActiveSession(sid, user, company, Set.of(Role.IT_ADMIN))))
        .thenReturn(Optional.of(new AccountRepository.ActiveSession(sid, user, UUID.randomUUID(), scope.roles())))
        .thenReturn(Optional.empty());
    assertThat(sessions.stillPermits(scope, ASK_AND_CITE)).isTrue();
    assertThat(sessions.stillPermits(scope, ASK_AND_CITE)).isFalse();
    assertThat(sessions.stillPermits(scope, ASK_AND_CITE)).isFalse();
    assertThat(sessions.stillPermits(scope, ASK_AND_CITE)).isFalse();
    assertThat(sessions.stillPermits(new AccessScope(company, user, scope.knowledgeBaseIds(), scope.roles()), ASK_AND_CITE)).isFalse();
  }
}
