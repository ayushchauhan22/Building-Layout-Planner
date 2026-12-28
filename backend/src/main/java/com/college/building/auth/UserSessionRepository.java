package com.college.building.auth;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Optional;

public interface UserSessionRepository extends JpaRepository<UserSession, Long> {

    Optional<UserSession> findByTokenHash(String tokenHash);

    Optional<UserSession> findByPreviousTokenHashAndPreviousValidUntilAfter(String previousTokenHash, Instant now);

    @Modifying
    @Query("delete from UserSession s where s.expiresAt < :now")
    int deleteExpired(Instant now);

    @Modifying
    @Query("delete from UserSession s where s.user.id = :userId")
    int deleteAllForUser(Long userId);
}
