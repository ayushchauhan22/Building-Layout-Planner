package com.college.building.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ChangePasswordRequest(
        @NotBlank(message = "is required") String currentPassword,
        @NotBlank(message = "is required") @Size(min = 8, max = 128, message = "must be 8 to 128 characters") String newPassword
) {
}
