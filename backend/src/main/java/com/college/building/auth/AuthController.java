package com.college.building.auth;

import com.college.building.config.SessionAuthFilter;
import com.college.building.user.User;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;
    private final SessionService sessionService;
    private final SessionCookies cookies;
    private final CurrentUser currentUser;
    private final PasswordResetService passwordReset;

    public AuthController(AuthService authService, SessionService sessionService, SessionCookies cookies,
                          CurrentUser currentUser, PasswordResetService passwordReset) {
        this.passwordReset = passwordReset;
        this.authService = authService;
        this.sessionService = sessionService;
        this.cookies = cookies;
        this.currentUser = currentUser;
    }

    @PostMapping("/signup")
    public ResponseEntity<AuthResponse> signup(@Valid @RequestBody SignupRequest request, HttpServletRequest http,
                                               HttpServletResponse response) {
        User user = authService.signup(request);
        return ResponseEntity.ok(startSession(user, http, response));
    }

    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(@Valid @RequestBody LoginRequest request, HttpServletRequest http,
                                              HttpServletResponse response) {
        User user = authService.authenticate(request);
        return ResponseEntity.ok(startSession(user, http, response));
    }

    // Invalidates the server session and expires the cookie (also clears a stale cookie)
    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest http, HttpServletResponse response) {
        sessionService.invalidate(cookies.read(http));
        cookies.clear(response);
        return ResponseEntity.noContent().build();
    }

    // Same answer for known and unknown addresses, so this cannot be used to find out who has an account
    @PostMapping("/forgot-password")
    public ResponseEntity<Void> forgotPassword(@Valid @RequestBody ForgotPasswordRequest request) {
        passwordReset.request(request.email());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/reset-password")
    public ResponseEntity<Void> resetPassword(@Valid @RequestBody ResetPasswordRequest request, HttpServletResponse response) {
        passwordReset.reset(request.token(), request.newPassword());
        cookies.clear(response);
        return ResponseEntity.noContent().build();
    }

    // Used by the frontend on page load to learn whether the cookie is still a valid session
    @GetMapping("/me")
    public AuthResponse me(HttpServletRequest http) {
        return toResponse(currentUser.get(), (UserSession) http.getAttribute(SessionAuthFilter.SESSION_ATTRIBUTE));
    }

    @PutMapping("/profile")
    public AuthResponse updateProfile(@Valid @RequestBody UpdateProfileRequest request, HttpServletRequest http) {
        User user = authService.updateName(currentUser.get(), request.name());
        return toResponse(user, (UserSession) http.getAttribute(SessionAuthFilter.SESSION_ATTRIBUTE));
    }

    // After a password change every other session is dropped and this browser gets a fresh one
    @PutMapping("/password")
    public ResponseEntity<AuthResponse> changePassword(@Valid @RequestBody ChangePasswordRequest request,
                                                       HttpServletRequest http, HttpServletResponse response) {
        User user = currentUser.get();
        authService.changePassword(user, request.currentPassword(), request.newPassword());
        sessionService.invalidateAllFor(user);
        return ResponseEntity.ok(startSession(user, http, response));
    }

    private AuthResponse startSession(User user, HttpServletRequest http, HttpServletResponse response) {
        // A login always replaces whatever session the browser sent (prevents session fixation)
        sessionService.invalidate(cookies.read(http));
        String token = sessionService.create(user);
        cookies.write(response, token);
        UserSession session = sessionService.resolve(token).orElseThrow().session();
        return toResponse(user, session);
    }

    private AuthResponse toResponse(User user, UserSession session) {
        return new AuthResponse(user.getId(), user.getName(), user.getEmail(), sessionService.csrfTokenFor(session));
    }
}
