package com.college.building.config;

import com.college.building.auth.SessionCookies;
import com.college.building.auth.SessionService;
import com.college.building.auth.UserSession;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;

/** Reads the HttpOnly session cookie, loads the session from the database and authenticates the request. */
public class SessionAuthFilter extends OncePerRequestFilter {

    public static final String SESSION_ATTRIBUTE = SessionAuthFilter.class.getName() + ".SESSION";

    private final SessionService sessionService;
    private final SessionCookies cookies;

    public SessionAuthFilter(SessionService sessionService, SessionCookies cookies) {
        this.sessionService = sessionService;
        this.cookies = cookies;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String token = cookies.read(request);
        if (token != null) {
            sessionService.resolve(token).ifPresentOrElse(resolved -> {
                UserSession session = resolved.session();
                request.setAttribute(SESSION_ATTRIBUTE, session);
                // The principal is the User entity: controllers get it from CurrentUser without another query
                SecurityContextHolder.getContext().setAuthentication(
                        new UsernamePasswordAuthenticationToken(session.getUser(), null, List.of()));
                if (resolved.rotatedToken() != null) {
                    cookies.write(response, resolved.rotatedToken());
                }
            }, () -> cookies.clear(response));
        }
        chain.doFilter(request, response);
    }
}
