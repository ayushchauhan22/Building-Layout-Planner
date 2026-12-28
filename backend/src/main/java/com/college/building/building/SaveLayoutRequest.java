package com.college.building.building;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import com.college.building.template.TemplateSnapshot;
import jakarta.validation.constraints.Size;

import java.util.List;

// The whole layout of a project, sent when the user presses Save
public record SaveLayoutRequest(
        @DecimalMin(value = "10", message = "site width must be at least 10")
        @DecimalMax(value = "5000", message = "site width must be at most 5000") double siteWidth,
        @DecimalMin(value = "10", message = "site length must be at least 10")
        @DecimalMax(value = "5000", message = "site length must be at most 5000") double siteLength,
        @NotNull @Size(max = 200, message = "too many buildings") @Valid List<BuildingData> buildings,
        // parking areas and basements; optional so older clients keep working
        @Size(max = 200, message = "too many site elements") @Valid List<ElementData> elements
) {

    public record ElementData(
            @NotBlank @Pattern(regexp = "PARKING|BASEMENT", message = "must be PARKING or BASEMENT") String type,
            @Size(max = 100) String name,
            @DecimalMin("-100000") @DecimalMax("100000") double positionX,
            @DecimalMin("-100000") @DecimalMax("100000") double positionZ,
            @DecimalMin("-100000") @DecimalMax("100000") double rotation,
            @DecimalMin(value = "3", message = "width must be at least 3 m") @DecimalMax("500") double width,
            @DecimalMin(value = "3", message = "length must be at least 3 m") @DecimalMax("500") double length,
            @Min(1) @Max(10) Integer levels,
            @DecimalMin("2") @DecimalMax("8") Double levelHeight
    ) {
    }

    public record BuildingData(
            @NotBlank @Size(max = 100) String name,
            @NotNull Long templateId,
            @DecimalMin("-100000") @DecimalMax("100000") double positionX,
            @DecimalMin("-100000") @DecimalMax("100000") double positionY,
            @DecimalMin("-100000") @DecimalMax("100000") double positionZ,
            // degrees, any angle; stored normalised to [0, 360)
            @DecimalMin("-100000") @DecimalMax("100000") double rotation,
            @Min(1) @Max(100) int numberOfFloors,
            @DecimalMin("1") @DecimalMax("20") double floorHeight,
            // Mix definition used everywhere: percentage of the apartments ON EACH FLOOR, the same on every floor
            @Min(1) @Max(30) int unitsPerFloor,
            @NotEmpty @Size(max = 20) @Valid List<DistributionData> distribution
    ) {
    }

    // snapshot is optional: when it is missing the server takes one from the template as it is now
    public record DistributionData(@NotNull Long templateId, @Min(0) @Max(100) int percentage,
                                   @Valid TemplateSnapshot snapshot) {
    }
}
