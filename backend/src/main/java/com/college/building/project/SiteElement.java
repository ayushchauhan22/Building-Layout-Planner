package com.college.building.project;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

/** Simple non-apartment things on the site: a parking area or a basement. Rectangles, in metres. */
@Entity
@Table(name = "site_elements")
public class SiteElement {

    public static final String PARKING = "PARKING";
    public static final String BASEMENT = "BASEMENT";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "project_id", nullable = false)
    @JsonIgnore
    private Project project;

    @Column(nullable = false, length = 20)
    private String type;

    private String name;

    // centre of the rectangle on the site
    private double positionX;
    private double positionZ;
    private double rotation;

    private double width;
    private double length;

    // basements only: number of underground floors and the height of each
    private Integer levels;
    private Double levelHeight;

    public Long getId() { return id; }

    public Project getProject() { return project; }
    public void setProject(Project project) { this.project = project; }

    public String getType() { return type; }
    public void setType(String type) { this.type = type; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public double getPositionX() { return positionX; }
    public void setPositionX(double positionX) { this.positionX = positionX; }

    public double getPositionZ() { return positionZ; }
    public void setPositionZ(double positionZ) { this.positionZ = positionZ; }

    public double getRotation() { return rotation; }
    public void setRotation(double rotation) { this.rotation = ((rotation % 360) + 360) % 360; }

    public double getWidth() { return width; }
    public void setWidth(double width) { this.width = width; }

    public double getLength() { return length; }
    public void setLength(double length) { this.length = length; }

    public Integer getLevels() { return levels; }
    public void setLevels(Integer levels) { this.levels = levels; }

    public Double getLevelHeight() { return levelHeight; }
    public void setLevelHeight(Double levelHeight) { this.levelHeight = levelHeight; }
}
