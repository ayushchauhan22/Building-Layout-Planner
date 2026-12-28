package com.college.building.project;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;

public record CreateProjectRequest(
        @NotBlank(message = "is required") String name,
        @DecimalMin(value = "10", message = "must be at least 10") double siteWidth,
        @DecimalMin(value = "10", message = "must be at least 10") double siteLength
) {
}
