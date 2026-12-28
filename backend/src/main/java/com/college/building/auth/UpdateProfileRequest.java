package com.college.building.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record UpdateProfileRequest(@NotBlank(message = "is required") @Size(max = 100) String name) {
}
