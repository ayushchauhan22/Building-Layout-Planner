package com.college.building.config;

import com.college.building.auth.SessionService;
import com.college.building.auth.UserSession;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.URI;
import java.util.Set;

/**
 * CSRF protection for cookie authentication, in three layers:
 * 1. SameSite on the session cookie (browser side)
 * 2. Origin/Referer of every state-changing request must be the real frontend origin
 * 3. authenticated state-changing requests must carry the X-CSRF-Token header bound to the session
 * Login/signup have no session yet, so they only get layers 1 and 2 (login-CSRF protection).
 */
public class CsrfOriginFilter extends OncePerRequestFilter {

    public static final String HEADER = "X-CSRF-Token";
    private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS", "TRACE");
    // These start/stop sessions, so they cannot rely on a per-session token (the Origin check still applies)
    private static final Set<String> TOKEN_EXEMPT_PATHS = Set.of("/api/auth/login", "/api/auth/signup", "/api/auth/logout",
            "/api/auth/forgot-password", "/api/auth/reset-password");

    private final SessionService sessionService;
    private final String allowedOrigin;

    public CsrfOriginFilter(SessionService sessionService, String allowedOrigin) {
        this.sessionService = sessionService;
        this.allowedOrigin = stripTrailingSlash(allowedOrigin);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (SAFE_METHODS.contains(request.getMethod())) {
            chain.doFilter(request, response);
            return;
        }

        String origin = request.getHeader("Origin");
        if (origin == null) {
            origin = originOf(request.getHeader("Referer"));
        }
        if (origin != null && !stripTrailingSlash(origin).equalsIgnoreCase(allowedOrigin)) {
            reject(response, "Request origin is not allowed");
            return;
        }

        UserSession session = (UserSession) request.getAttribute(SessionAuthFilter.SESSION_ATTRIBUTE);
        if (session != null && !TOKEN_EXEMPT_PATHS.contains(request.getRequestURI())
                && !sessionService.csrfTokenMatches(session, request.getHeader(HEADER))) {
            reject(response, "Missing or invalid CSRF token");
            return;
        }
        chain.doFilter(request, response);
    }

    private static void reject(HttpServletResponse response, String message) throws IOException {
        response.setStatus(HttpServletResponse.SC_FORBIDDEN);
        response.setContentType("application/json");
        response.getWriter().write("{\"code\":\"CSRF_INVALID\",\"message\":\"" + message + "\"}");
    }

    private static String originOf(String referer) {
        if (referer == null || referer.isBlank()) {
            return null;
        }
        try {
            URI uri = URI.create(referer);
            if (uri.getScheme() == null || uri.getHost() == null) {
                return "invalid";
            }
            return uri.getScheme() + "://" + uri.getHost() + (uri.getPort() > 0 ? ":" + uri.getPort() : "");
        } catch (IllegalArgumentException ex) {
            return "invalid";
        }
    }

    private static String stripTrailingSlash(String value) {
        return value.endsWith("/") ? value.substring(0, value.length() - 1) : value;
    }
}
