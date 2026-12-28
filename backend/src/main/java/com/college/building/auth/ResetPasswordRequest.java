package com.college.building.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ResetPasswordRequest(
        @NotBlank(message = "is required") @Size(max = 128) String token,
        @NotBlank(message = "is required") @Size(min = 8, max = 128, message = "must be 8 to 128 characters") String newPassword
) {
}
