package com.college.building.auth;

import com.college.building.TestSupport;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MvcResult;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

// Production settings: the cookie must carry Secure (plus HttpOnly and SameSite)
@TestPropertySource(properties = {"app.cookie.secure=true", "app.cookie.same-site=Strict", "app.cookie.domain=api.example.com"})
class SecureCookieTest extends TestSupport {

    @Test
    void productionCookieIsSecureHttpOnlySameSiteAndScoped() throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/signup")
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("name", "A", "email", "secure@example.com", "password", PASSWORD))))
                .andReturn();
        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        assertThat(result.getResponse().getHeader("Set-Cookie"))
                .contains("Secure").contains("HttpOnly").contains("SameSite=Strict")
                .contains("Path=/api").contains("Domain=api.example.com");
    }
}
