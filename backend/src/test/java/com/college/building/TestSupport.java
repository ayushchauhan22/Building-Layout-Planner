package com.college.building;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.Map;
import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public abstract class TestSupport {

    public static final String ORIGIN = "http://localhost:5173";
    public static final String PASSWORD = "correct-horse-battery";

    @Autowired
    protected MockMvc mvc;
    @Autowired
    protected ObjectMapper json;

    /** A logged-in browser: the HttpOnly cookie value plus the in-memory CSRF token. */
    public record Browser(String email, String cookie, String csrf, Long userId) {

        public MockHttpServletRequestBuilder sign(MockHttpServletRequestBuilder request) {
            return request.cookie(new Cookie("BP_SESSION", cookie))
                    .header("Origin", ORIGIN)
                    .header("X-CSRF-Token", csrf);
        }

        public MockHttpServletRequestBuilder get(MockHttpServletRequestBuilder request) {
            return request.cookie(new Cookie("BP_SESSION", cookie)).header("Origin", ORIGIN);
        }
    }

    protected Browser signup() throws Exception {
        String email = "user-" + UUID.randomUUID() + "@example.com";
        MvcResult result = mvc.perform(post("/api/auth/signup")
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("name", "Test User", "email", email, "password", PASSWORD))))
                .andReturn();
        return toBrowser(email, result);
    }

    protected Browser login(String email) throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/login")
                        .header("Origin", ORIGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", email, "password", PASSWORD))))
                .andReturn();
        return toBrowser(email, result);
    }

    protected Browser toBrowser(String email, MvcResult result) throws Exception {
        MockHttpServletResponse response = result.getResponse();
        if (response.getStatus() != 200) {
            throw new AssertionError("auth failed with status " + response.getStatus() + " " + response.getContentAsString());
        }
        String cookie = cookieValue(response);
        JsonNode body = json.readTree(response.getContentAsString());
        return new Browser(email, cookie, body.get("csrfToken").asText(), body.get("userId").asLong());
    }

    protected static String cookieValue(MockHttpServletResponse response) {
        for (String header : response.getHeaders("Set-Cookie")) {
            if (header.startsWith("BP_SESSION=") && !header.startsWith("BP_SESSION=;")) {
                return header.substring("BP_SESSION=".length(), header.indexOf(';'));
            }
        }
        throw new AssertionError("no BP_SESSION cookie was set: " + response.getHeaders("Set-Cookie"));
    }

    protected long createProject(Browser browser) throws Exception {
        MvcResult result = mvc.perform(browser.sign(post("/api/projects"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"P\",\"siteWidth\":100,\"siteLength\":80}"))
                .andReturn();
        if (result.getResponse().getStatus() != 200) {
            throw new AssertionError("create project failed: " + result.getResponse().getContentAsString());
        }
        return json.readTree(result.getResponse().getContentAsString()).get("id").asLong();
    }

    protected MockHttpServletRequestBuilder putLayout(Browser browser, long projectId, String body) {
        return browser.sign(put("/api/projects/" + projectId + "/layout"))
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
    }
}
