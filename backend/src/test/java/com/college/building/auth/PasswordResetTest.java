package com.college.building.auth;

import com.college.building.TestSupport;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class PasswordResetTest extends TestSupport {

    @Autowired
    PasswordResetTokenRepository tokens;
    @Value("${app.storage.dir}")
    String storageDir;

    private Path outbox() {
        return Paths.get(storageDir).toAbsolutePath().normalize().resolve("dev-outbox");
    }

    private String latestToken(String email) throws IOException {
        try (Stream<Path> files = Files.list(outbox())) {
            Path newest = files.filter(f -> readQuietly(f).startsWith("To: " + email))
                    .max((a, b) -> a.getFileName().toString().compareTo(b.getFileName().toString())).orElseThrow();
            Matcher m = Pattern.compile("token=([A-Za-z0-9_-]+)").matcher(Files.readString(newest));
            assertThat(m.find()).isTrue();
            return m.group(1);
        }
    }

    private static String readQuietly(Path p) {
        try {
            return Files.readString(p);
        } catch (IOException e) {
            return "";
        }
    }

    private void forgot(String email) throws Exception {
        mvc.perform(post("/api/auth/forgot-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", email))))
                .andExpect(status().isNoContent());
    }

    @Test
    void resetFlowSetsANewPasswordOnceAndEndsAllSessions() throws Exception {
        Browser browser = signup();
        forgot(browser.email());
        String token = latestToken(browser.email());

        mvc.perform(post("/api/auth/reset-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("token", token, "newPassword", "a-brand-new-password"))))
                .andExpect(status().isNoContent());

        // the existing session is gone, the old password is gone, the new one works
        mvc.perform(browser.get(get("/api/auth/me"))).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/login").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", browser.email(), "password", PASSWORD))))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/login").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", browser.email(), "password", "a-brand-new-password"))))
                .andExpect(status().isOk());

        // a reset link works exactly once
        mvc.perform(post("/api/auth/reset-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("token", token, "newPassword", "yet-another-password"))))
                .andExpect(status().isBadRequest());
    }

    @Test
    void unknownAddressesGetTheSameAnswerAndNoMessage() throws Exception {
        long before;
        try (Stream<Path> files = Files.exists(outbox()) ? Files.list(outbox()) : Stream.empty()) {
            before = files.count();
        }
        forgot("nobody-" + System.nanoTime() + "@example.com");
        try (Stream<Path> files = Files.exists(outbox()) ? Files.list(outbox()) : Stream.empty()) {
            assertThat(files.count()).isEqualTo(before);
        }
    }

    @Test
    void expiredOrInventedTokensAreRejected() throws Exception {
        Browser browser = signup();
        forgot(browser.email());
        String token = latestToken(browser.email());
        PasswordResetToken stored = tokens.findByTokenHash(SessionService.hash(token)).orElseThrow();
        stored.setExpiresAt(Instant.now().minus(Duration.ofMinutes(1)));
        tokens.save(stored);

        for (String bad : new String[]{token, "not-a-real-token"}) {
            mvc.perform(post("/api/auth/reset-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(Map.of("token", bad, "newPassword", "a-brand-new-password"))))
                    .andExpect(status().isBadRequest());
        }
        // the password did not change
        login(browser.email());
    }

    @Test
    void repeatedRequestsAreThrottledAndTokensAreStoredHashed() throws Exception {
        Browser browser = signup();
        forgot(browser.email());
        forgot(browser.email()); // within a minute: ignored
        assertThat(tokens.findAll().stream().filter(t -> t.getUser().getId().equals(browser.userId())).count()).isEqualTo(1);
        String token = latestToken(browser.email());
        assertThat(tokens.findAll().stream().anyMatch(t -> t.getTokenHash().equals(token))).isFalse();
    }
}
