package com.college.building.auth;

import com.college.building.TestSupport;
import com.college.building.user.User;
import com.college.building.user.UserRepository;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MvcResult;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AuthSecurityTest extends TestSupport {

    @Autowired
    UserSessionRepository sessions;
    @Autowired
    UserRepository users;

    // ---- login / session ---------------------------------------------------------------------------

    @Test
    void signupSetsHttpOnlySameSiteCookieAndNeverReturnsATokenInTheBody() throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/signup")
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("name", "A", "email", "cookie@example.com", "password", PASSWORD))))
                .andExpect(status().isOk())
                .andReturn();

        String setCookie = result.getResponse().getHeader("Set-Cookie");
        assertThat(setCookie).contains("BP_SESSION=").contains("HttpOnly").contains("SameSite=Lax").contains("Path=/api");
        String body = result.getResponse().getContentAsString();
        assertThat(body).doesNotContain("\"token\"").doesNotContain(PASSWORD).contains("csrfToken");
    }

    @Test
    void passwordsAreStoredAsBcryptHashes() throws Exception {
        Browser browser = signup();
        User user = users.findById(browser.userId()).orElseThrow();
        assertThat(user.getPassword()).startsWith("$2").isNotEqualTo(PASSWORD);
    }

    @Test
    void protectedEndpointWithoutCookieIsUnauthorizedJson() throws Exception {
        mvc.perform(get("/api/projects").header("Origin", ORIGIN))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    @Test
    void meReturnsTheUserForAValidCookieAndRejectsGarbage() throws Exception {
        Browser browser = signup();
        mvc.perform(browser.get(get("/api/auth/me")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value(browser.email()))
                .andExpect(jsonPath("$.csrfToken").value(browser.csrf()));

        mvc.perform(get("/api/auth/me").cookie(new Cookie("BP_SESSION", "not-a-real-session")))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void wrongPasswordAndUnknownUserGetTheSameGenericError() throws Exception {
        Browser browser = signup();
        String wrongPassword = mvc.perform(post("/api/auth/login").header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", browser.email(), "password", "wrong-password-1"))))
                .andExpect(status().isUnauthorized()).andReturn().getResponse().getContentAsString();
        String unknownUser = mvc.perform(post("/api/auth/login").header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", "nobody@example.com", "password", "wrong-password-1"))))
                .andExpect(status().isUnauthorized()).andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(wrongPassword).get("message")).isEqualTo(json.readTree(unknownUser).get("message"));
    }

    @Test
    void logoutInvalidatesTheServerSessionAndExpiresTheCookie() throws Exception {
        Browser browser = signup();
        MockHttpServletResponse response = mvc.perform(browser.sign(post("/api/auth/logout")))
                .andExpect(status().isNoContent()).andReturn().getResponse();
        assertThat(response.getHeader("Set-Cookie")).contains("BP_SESSION=;").contains("Max-Age=0");

        // the old cookie value is dead on the server even if somebody kept a copy
        mvc.perform(browser.get(get("/api/projects"))).andExpect(status().isUnauthorized());
        assertThat(sessions.findByTokenHash(SessionService.hash(browser.cookie()))).isEmpty();
    }

    @Test
    void loginReplacesTheSessionTheBrowserSent() throws Exception {
        Browser first = signup();
        MvcResult result = mvc.perform(post("/api/auth/login").header("Origin", ORIGIN)
                        .cookie(new Cookie("BP_SESSION", first.cookie()))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", first.email(), "password", PASSWORD))))
                .andExpect(status().isOk()).andReturn();
        String second = cookieValue(result.getResponse());
        assertThat(second).isNotEqualTo(first.cookie());
        mvc.perform(get("/api/auth/me").cookie(new Cookie("BP_SESSION", first.cookie()))).andExpect(status().isUnauthorized());
    }

    // ---- expiry / rotation -------------------------------------------------------------------------

    @Test
    void sessionExpiresAfterTheIdleTimeout() throws Exception {
        Browser browser = signup();
        UserSession session = sessions.findByTokenHash(SessionService.hash(browser.cookie())).orElseThrow();
        session.setLastSeenAt(Instant.now().minus(Duration.ofDays(1)));
        sessions.save(session);
        mvc.perform(browser.get(get("/api/projects"))).andExpect(status().isUnauthorized());
    }

    @Test
    void sessionExpiresAtTheAbsoluteLimit() throws Exception {
        Browser browser = signup();
        UserSession session = sessions.findByTokenHash(SessionService.hash(browser.cookie())).orElseThrow();
        session.setExpiresAt(Instant.now().minusSeconds(5));
        sessions.save(session);
        mvc.perform(browser.get(get("/api/auth/me"))).andExpect(status().isUnauthorized());
    }

    @Test
    void cookieValueIsRotatedAndTheOldOneWorksOnlyBrieflyAsGrace() throws Exception {
        Browser browser = signup();
        UserSession session = sessions.findByTokenHash(SessionService.hash(browser.cookie())).orElseThrow();
        session.setRotatedAt(Instant.now().minus(Duration.ofHours(1)));
        sessions.save(session);

        MockHttpServletResponse response = mvc.perform(browser.get(get("/api/auth/me")))
                .andExpect(status().isOk()).andReturn().getResponse();
        String rotated = cookieValue(response);
        assertThat(rotated).isNotEqualTo(browser.cookie());

        // parallel request still holding the old cookie is accepted during the grace period ...
        mvc.perform(browser.get(get("/api/auth/me"))).andExpect(status().isOk());
        // ... the new cookie works, and the CSRF token stays valid because it is bound to the session id
        mvc.perform(get("/api/auth/me").cookie(new Cookie("BP_SESSION", rotated))).andExpect(status().isOk());
        UserSession after = sessions.findByTokenHash(SessionService.hash(rotated)).orElseThrow();
        after.setPreviousValidUntil(Instant.now().minusSeconds(1));
        sessions.save(after);
        mvc.perform(browser.get(get("/api/auth/me"))).andExpect(status().isUnauthorized());
    }

    // ---- CSRF / origin -----------------------------------------------------------------------------

    @Test
    void stateChangingRequestWithoutCsrfTokenIsRejected() throws Exception {
        Browser browser = signup();
        mvc.perform(post("/api/projects").cookie(new Cookie("BP_SESSION", browser.cookie()))
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"x\",\"siteWidth\":100,\"siteLength\":80}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CSRF_INVALID"));
    }

    @Test
    void wrongCsrfTokenIsRejectedAndRightTokenIsAccepted() throws Exception {
        Browser browser = signup();
        mvc.perform(post("/api/projects").cookie(new Cookie("BP_SESSION", browser.cookie()))
                        .header("Origin", ORIGIN).header("X-CSRF-Token", "forged")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"x\",\"siteWidth\":100,\"siteLength\":80}"))
                .andExpect(status().isForbidden());

        // a token from another user's session is not valid for this session
        Browser other = signup();
        mvc.perform(post("/api/projects").cookie(new Cookie("BP_SESSION", browser.cookie()))
                        .header("Origin", ORIGIN).header("X-CSRF-Token", other.csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"x\",\"siteWidth\":100,\"siteLength\":80}"))
                .andExpect(status().isForbidden());

        mvc.perform(browser.sign(post("/api/projects"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"x\",\"siteWidth\":100,\"siteLength\":80}"))
                .andExpect(status().isOk());
    }

    @Test
    void requestFromAnotherOriginIsRejectedEvenWithAValidToken() throws Exception {
        Browser browser = signup();
        mvc.perform(post("/api/projects").cookie(new Cookie("BP_SESSION", browser.cookie()))
                        .header("Origin", "https://evil.example").header("X-CSRF-Token", browser.csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"x\",\"siteWidth\":100,\"siteLength\":80}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void loginFromAnotherOriginIsRejected() throws Exception {
        mvc.perform(post("/api/auth/login").header("Origin", "https://evil.example")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"a@example.com\",\"password\":\"whatever-123\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void safeMethodsNeedNoCsrfToken() throws Exception {
        Browser browser = signup();
        mvc.perform(browser.get(get("/api/projects"))).andExpect(status().isOk());
    }

    // ---- CORS ---------------------------------------------------------------------------------------

    @Test
    void corsAllowsOnlyTheRealFrontendOriginWithCredentials() throws Exception {
        mvc.perform(options("/api/projects").header("Origin", ORIGIN)
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "content-type,x-csrf-token"))
                .andExpect(status().isOk())
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header()
                        .string("Access-Control-Allow-Origin", ORIGIN))
                .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header()
                        .string("Access-Control-Allow-Credentials", "true"));

        mvc.perform(options("/api/projects").header("Origin", "https://evil.example")
                        .header("Access-Control-Request-Method", "POST"))
                .andExpect(status().isForbidden());

        // arbitrary request headers are not whitelisted
        mvc.perform(options("/api/projects").header("Origin", ORIGIN)
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "authorization"))
                .andExpect(status().isForbidden());
    }

    // ---- authorization (IDOR) ----------------------------------------------------------------------

    @Test
    void aUserCannotReadChangeOrDeleteAnotherUsersProject() throws Exception {
        Browser alice = signup();
        Browser bob = signup();
        long projectId = createProject(alice);

        mvc.perform(bob.get(get("/api/projects/" + projectId))).andExpect(status().isNotFound());
        mvc.perform(putLayout(bob, projectId, "{\"siteWidth\":50,\"siteLength\":50,\"buildings\":[]}"))
                .andExpect(status().isNotFound());
        mvc.perform(bob.sign(delete("/api/projects/" + projectId))).andExpect(status().isNotFound());

        // still intact and still Alice's
        mvc.perform(alice.get(get("/api/projects/" + projectId))).andExpect(status().isOk());
        MvcResult list = mvc.perform(bob.get(get("/api/projects"))).andExpect(status().isOk()).andReturn();
        assertThat(list.getResponse().getContentAsString()).doesNotContain("\"id\":" + projectId);
    }

    @Test
    void changingPasswordDropsOtherSessionsAndNeedsTheCurrentPassword() throws Exception {
        Browser laptop = signup();
        Browser phone = login(laptop.email());

        mvc.perform(laptop.sign(put("/api/auth/password")).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("currentPassword", "wrong", "newPassword", "another-long-password"))))
                .andExpect(status().isBadRequest());
        // ... and the session stays valid after a wrong current password
        mvc.perform(laptop.get(get("/api/auth/me"))).andExpect(status().isOk());

        MockHttpServletResponse response = mvc.perform(laptop.sign(put("/api/auth/password")).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("currentPassword", PASSWORD, "newPassword", "another-long-password"))))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertThat(cookieValue(response)).isNotBlank();

        mvc.perform(phone.get(get("/api/auth/me"))).andExpect(status().isUnauthorized());
        mvc.perform(laptop.get(get("/api/auth/me"))).andExpect(status().isUnauthorized()); // old cookie replaced as well
    }

    @Test
    void shortPasswordsAreRejectedAtSignup() throws Exception {
        mvc.perform(post("/api/auth/signup").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("name", "A", "email", "short@example.com", "password", "short"))))
                .andExpect(status().isBadRequest());
    }

    @Test
    void emailsAreCaseInsensitiveAndUnique() throws Exception {
        Browser first = signup();
        mvc.perform(post("/api/auth/signup").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("name", "Dup", "email", first.email().toUpperCase(), "password", PASSWORD))))
                .andExpect(status().isConflict());
        assertThat(List.of(login(first.email().toUpperCase()).cookie())).isNotEmpty();
    }
}
