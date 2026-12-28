package com.college.building.template;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Create / full-replace request for a template. When `geometry` is present it decides width, length and area. */
public record TemplateRequest(
        @NotBlank @Size(max = 120) String name,
        @NotBlank @Size(max = 40) String type,
        @Size(max = 1000) String description,
        @Min(0) @Max(20) int bedrooms,
        @Min(0) @Max(20) int bathrooms,
        @DecimalMin("2") @DecimalMax("200") double width,
        @DecimalMin("2") @DecimalMax("200") double length,
        @DecimalMin("2") @DecimalMax("10") double floorHeight,
        @Pattern(regexp = "^#[0-9a-fA-F]{6}$", message = "must look like #aabbcc") String color,
        @Min(1) @Max(200) int maxFloors,
        // key returned by POST /api/files/floor-plans
        @Size(max = 80) String imageKey,
        // legacy: a data URL is converted into a stored file; plain paths (/templates/x.svg) are kept as they are
        String floorPlanImage,
        @Valid GeometryDto geometry
) {
}
