package com.college.building.auth;

import com.college.building.exception.EmailAlreadyExistsException;
import com.college.building.exception.InvalidCredentialsException;
import com.college.building.user.User;
import com.college.building.user.UserRepository;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    // Compared against when the e-mail is unknown so "no such user" and "wrong password" take the same time
    private final String dummyHash;

    public AuthService(UserRepository userRepository, PasswordEncoder passwordEncoder) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.dummyHash = passwordEncoder.encode("not-a-real-password");
    }

    @Transactional
    public User signup(SignupRequest request) {
        String email = normalize(request.getEmail());
        if (userRepository.existsByEmailIgnoreCase(email)) {
            throw new EmailAlreadyExistsException("Email already exists");
        }

        User user = new User();
        user.setName(request.getName().trim());
        user.setEmail(email);
        user.setPassword(passwordEncoder.encode(request.getPassword()));
        return userRepository.save(user);
    }

    public User authenticate(LoginRequest request) {
        User user = userRepository.findByEmailIgnoreCase(normalize(request.getEmail())).orElse(null);
        if (user == null) {
            passwordEncoder.matches(request.getPassword(), dummyHash);
            throw new InvalidCredentialsException("Invalid email or password");
        }
        if (!passwordEncoder.matches(request.getPassword(), user.getPassword())) {
            throw new InvalidCredentialsException("Invalid email or password");
        }
        return user;
    }

    @Transactional
    public void changePassword(User user, String currentPassword, String newPassword) {
        User stored = userRepository.findById(user.getId()).orElseThrow();
        if (!passwordEncoder.matches(currentPassword, stored.getPassword())) {
            // 400, not 401: the user IS logged in. A 401 would be taken by the client as "session expired".
            throw new IllegalArgumentException("Current password is incorrect");
        }
        stored.setPassword(passwordEncoder.encode(newPassword));
        userRepository.save(stored);
    }

    @Transactional
    public User updateName(User user, String name) {
        User stored = userRepository.findById(user.getId()).orElseThrow();
        stored.setName(name.trim());
        return userRepository.save(stored);
    }

    private static String normalize(String email) {
        return email.trim().toLowerCase();
    }
}
