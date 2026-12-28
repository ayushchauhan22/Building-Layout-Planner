package com.college.building.template;

import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Geometry as exchanged with the client. Units are metres; origin = top-left corner of the footprint's bounding box,
 * x to the right, y downwards (the same frame in 2D, 3D and the collision checks).
 */
public record GeometryDto(
        @Size(min = 3, max = 500, message = "outline needs 3 to 500 points") double[][] outline,
        @Size(max = 2000, message = "too many walls") double[][] walls,
        @Size(max = 100, message = "too many rooms") List<Room> rooms,
        Double scaleMetersPerPixel,
        Integer imageWidthPx,
        Integer imageHeightPx,
        Calibration calibration,
        String extractionStatus,
        Double confidence,
        // "ESTIMATED" (scale guessed from the picture) or "CONFIRMED" (the user typed the real size); null = confirmed
        String dimensionsStatus
) {

    /**
     * One room / region of the apartment.
     * area, measuredWidth and measuredLength are always recomputed by the server from the polygon.
     * enteredWidth / enteredLength are what the user typed: they are metadata only and never change the geometry.
     */
    public record Room(
            @Size(max = 40) String id,
            @Size(max = 60) String name,
            @Size(max = 20) String type,
            double[][] polygon,
            Double area,
            Double measuredWidth,
            Double measuredLength,
            Double enteredWidth,
            Double enteredLength
    ) {
    }

    // Calibration line drawn on the image (pixels), the real length the user typed for it (metres), and where the
    // footprint's top-left corner sits in the working image (pixels) so the geometry can be re-aligned for editing
    public record Calibration(double[] p1, double[] p2, double realLength, double[] originPx) {
    }
}
