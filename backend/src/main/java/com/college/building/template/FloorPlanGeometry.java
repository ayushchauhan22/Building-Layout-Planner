package com.college.building.template;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OneToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

/**
 * Confirmed, editable geometry of one template (apartment unit), in metres.
 * Coordinates use the unit's own frame: origin = top-left of the bounding box, x to the right, y downwards.
 * Lists are stored as JSON text so the same schema works on PostgreSQL and H2.
 */
@Entity
@Table(name = "floor_plan_geometry")
public class FloorPlanGeometry {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "template_id", nullable = false, unique = true)
    private Template template;

    // [[x, y], ...] closed outer boundary, not repeated at the end
    @Column(columnDefinition = "text")
    private String outlineJson;

    // [[x1, y1, x2, y2], ...] internal walls
    @Column(columnDefinition = "text")
    private String wallsJson;

    // [{"label": "Kitchen", "x": 1.2, "y": 3.4}, ...]
    @Column(columnDefinition = "text")
    private String roomsJson;

    // {"p1": [px, py], "p2": [px, py], "realLength": 5.2} - the calibration line drawn on the image
    @Column(columnDefinition = "text")
    private String calibrationJson;

    private Double scaleMetersPerPixel;
    private Integer imageWidthPx;
    private Integer imageHeightPx;

    // "AUTO_CONFIRMED" (detected, then confirmed by the user), "MANUAL" (traced by hand)
    private String extractionStatus;
    // "ESTIMATED" = scale guessed from the picture, "CONFIRMED" = the user typed the real size (null in old rows = confirmed)
    private String dimensionsStatus;
    private Double confidence;
    private Integer version;

    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    @PrePersist
    void onCreate() {
        createdAt = LocalDateTime.now();
        updatedAt = createdAt;
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = LocalDateTime.now();
    }

    public Long getId() { return id; }

    public Template getTemplate() { return template; }
    public void setTemplate(Template template) { this.template = template; }

    public String getOutlineJson() { return outlineJson; }
    public void setOutlineJson(String outlineJson) { this.outlineJson = outlineJson; }

    public String getWallsJson() { return wallsJson; }
    public void setWallsJson(String wallsJson) { this.wallsJson = wallsJson; }

    public String getRoomsJson() { return roomsJson; }
    public void setRoomsJson(String roomsJson) { this.roomsJson = roomsJson; }

    public String getCalibrationJson() { return calibrationJson; }
    public void setCalibrationJson(String calibrationJson) { this.calibrationJson = calibrationJson; }

    public Double getScaleMetersPerPixel() { return scaleMetersPerPixel; }
    public void setScaleMetersPerPixel(Double scaleMetersPerPixel) { this.scaleMetersPerPixel = scaleMetersPerPixel; }

    public Integer getImageWidthPx() { return imageWidthPx; }
    public void setImageWidthPx(Integer imageWidthPx) { this.imageWidthPx = imageWidthPx; }

    public Integer getImageHeightPx() { return imageHeightPx; }
    public void setImageHeightPx(Integer imageHeightPx) { this.imageHeightPx = imageHeightPx; }

    public String getDimensionsStatus() { return dimensionsStatus; }
    public void setDimensionsStatus(String dimensionsStatus) { this.dimensionsStatus = dimensionsStatus; }

    public String getExtractionStatus() { return extractionStatus; }
    public void setExtractionStatus(String extractionStatus) { this.extractionStatus = extractionStatus; }

    public Double getConfidence() { return confidence; }
    public void setConfidence(Double confidence) { this.confidence = confidence; }

    public Integer getVersion() { return version; }
    public void setVersion(Integer version) { this.version = version; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
}
