package com.college.building.auth;

// The session itself lives in an HttpOnly cookie; the body only carries the profile and the per-session CSRF token
public record AuthResponse(Long userId, String name, String email, String csrfToken) {
}
