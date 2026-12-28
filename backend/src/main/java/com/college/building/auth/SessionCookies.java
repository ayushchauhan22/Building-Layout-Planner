package com.college.building.auth;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

import java.time.Duration;

/** Builds the session cookie: HttpOnly always; Secure/SameSite/Domain from configuration. */
@Component
public class SessionCookies {

    private final String name;
    private final boolean secure;
    private final String sameSite;
    private final String domain;
    private final String path;
    private final SessionService sessionService;

    public SessionCookies(
            SessionService sessionService,
            @Value("${app.session.cookie-name:BP_SESSION}") String name,
            @Value("${app.cookie.secure:true}") boolean secure,
            @Value("${app.cookie.same-site:Lax}") String sameSite,
            @Value("${app.cookie.domain:}") String domain,
            @Value("${app.cookie.path:/api}") String path
    ) {
        this.sessionService = sessionService;
        this.name = name;
        this.secure = secure;
        this.sameSite = sameSite;
        this.domain = domain;
        this.path = path;
    }

    public String name() {
        return name;
    }

    public String read(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return null;
        }
        for (Cookie cookie : cookies) {
            if (name.equals(cookie.getName())) {
                return cookie.getValue();
            }
        }
        return null;
    }

    public void write(HttpServletResponse response, String token) {
        add(response, build(token, sessionService.cookieMaxAge()));
    }

    public void clear(HttpServletResponse response) {
        add(response, build("", Duration.ZERO));
    }

    private ResponseCookie build(String value, Duration maxAge) {
        ResponseCookie.ResponseCookieBuilder builder = ResponseCookie.from(name, value)
                .httpOnly(true)
                .secure(secure)
                .sameSite(sameSite)
                .path(path)
                .maxAge(maxAge);
        if (!domain.isBlank()) {
            builder.domain(domain);
        }
        return builder.build();
    }

    private void add(HttpServletResponse response, ResponseCookie cookie) {
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }
}
