package com.college.building.template;

import com.college.building.user.User;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.LocalDateTime;

// NOTE for migrations: every column added after the first release is a boxed type, so `ddl-auto=update`
// can add it to a populated table (a primitive would be generated as NOT NULL and fail).
@Entity
@Table(name = "templates", indexes = {
        @Index(name = "idx_templates_type", columnList = "type"),
        @Index(name = "idx_templates_name", columnList = "name"),
        @Index(name = "idx_templates_owner", columnList = "owner_id")
})
public class Template {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String name;

    // Category used by the library filters, e.g. "2 BHK"
    @Column(nullable = false)
    private String type;

    @Column(length = 1000)
    private String description;

    private int bedrooms;
    private int bathrooms;

    // Footprint of one apartment unit: area in m2 and bounding box in metres
    private double area;
    private double width;
    private double length;

    private double floorHeight = 3;
    private String color;

    // Legacy / static image path (the seeded templates use files shipped with the frontend)
    @Column(columnDefinition = "text")
    private String floorPlanImage;

    @Column(columnDefinition = "text")
    private String previewImage;
    private int maxFloors = 20;

    // Uploaded image: only the storage key is kept here, the file lives in file storage
    private String imageKey;

    // Bumped on every edit. Buildings keep a snapshot of the revision they were placed with (see TemplateDistribution).
    private Integer revision;

    // Stable key of the built-in templates ("default-2bhk"...), so seeding can never duplicate them
    @Column(unique = true)
    private String systemKey;

    // Archived templates are hidden from the library and the pickers; buildings that already use them are unaffected.
    // Boxed so the column can be added to a populated table.
    private Boolean archived;

    // null = shared system template visible to everybody; otherwise only the owner sees / edits it
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "owner_id")
    private User owner;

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
    public void setId(Long id) { this.id = id; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getType() { return type; }
    public void setType(String type) { this.type = type; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public int getBedrooms() { return bedrooms; }
    public void setBedrooms(int bedrooms) { this.bedrooms = bedrooms; }

    public int getBathrooms() { return bathrooms; }
    public void setBathrooms(int bathrooms) { this.bathrooms = bathrooms; }

    public double getArea() { return area; }
    public void setArea(double area) { this.area = area; }

    public double getWidth() { return width; }
    public void setWidth(double width) { this.width = width; }

    public double getLength() { return length; }
    public void setLength(double length) { this.length = length; }

    public double getFloorHeight() { return floorHeight; }
    public void setFloorHeight(double floorHeight) { this.floorHeight = floorHeight; }

    public String getColor() { return color; }
    public void setColor(String color) { this.color = color; }

    public String getFloorPlanImage() { return floorPlanImage; }
    public void setFloorPlanImage(String floorPlanImage) { this.floorPlanImage = floorPlanImage; }

    public String getPreviewImage() { return previewImage; }
    public void setPreviewImage(String previewImage) { this.previewImage = previewImage; }

    public int getMaxFloors() { return maxFloors; }
    public void setMaxFloors(int maxFloors) { this.maxFloors = maxFloors; }

    public int getRevision() { return revision == null ? 1 : revision; }
    public void setRevision(int revision) { this.revision = revision; }

    public String getSystemKey() { return systemKey; }
    public void setSystemKey(String systemKey) { this.systemKey = systemKey; }

    public boolean isArchived() { return Boolean.TRUE.equals(archived); }
    public void setArchived(boolean archived) { this.archived = archived; }

    public String getImageKey() { return imageKey; }
    public void setImageKey(String imageKey) { this.imageKey = imageKey; }

    public User getOwner() { return owner; }
    public void setOwner(User owner) { this.owner = owner; }

    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
}
