package com.college.building.building;

import com.college.building.project.Project;
import com.college.building.template.Template;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "buildings")
public class Building {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String name;

    // First template of the distribution; the full mix is in `distribution`
    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "template_id", nullable = false)
    private Template template;

    // Centre of the footprint on the site, in metres (Y is the ground elevation)
    private double positionX;
    private double positionY;
    private double positionZ;

    // Legacy column (whole degrees, 0/90/180/270). Kept so old databases keep working; rotationDeg wins when set.
    private int rotation;

    // Rotation in degrees, any angle in [0, 360). Boxed so the column can be added to a populated table.
    private Double rotationDeg;

    private int numberOfFloors = 1;
    private double floorHeight = 3;

    // Apartments on each floor, split between the templates by the distribution percentages
    private int unitsPerFloor = 4;

    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id", nullable = false)
    @JsonIgnore
    private Project project;

    @OneToMany(mappedBy = "building", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.EAGER)
    private List<TemplateDistribution> distribution = new ArrayList<>();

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

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public Template getTemplate() { return template; }
    public void setTemplate(Template template) { this.template = template; }

    public double getPositionX() { return positionX; }
    public void setPositionX(double positionX) { this.positionX = positionX; }

    public double getPositionY() { return positionY; }
    public void setPositionY(double positionY) { this.positionY = positionY; }

    public double getPositionZ() { return positionZ; }
    public void setPositionZ(double positionZ) { this.positionZ = positionZ; }

    public double getRotation() { return rotationDeg != null ? rotationDeg : rotation; }

    public void setRotation(double degrees) {
        double normalised = ((degrees % 360) + 360) % 360;
        this.rotationDeg = normalised;
        this.rotation = (int) Math.round(normalised) % 360;
    }

    public int getNumberOfFloors() { return numberOfFloors; }
    public void setNumberOfFloors(int numberOfFloors) { this.numberOfFloors = numberOfFloors; }

    public double getFloorHeight() { return floorHeight; }
    public void setFloorHeight(double floorHeight) { this.floorHeight = floorHeight; }

    public int getUnitsPerFloor() { return unitsPerFloor; }
    public void setUnitsPerFloor(int unitsPerFloor) { this.unitsPerFloor = unitsPerFloor; }

    public Project getProject() { return project; }
    public void setProject(Project project) { this.project = project; }

    public List<TemplateDistribution> getDistribution() { return distribution; }
}
