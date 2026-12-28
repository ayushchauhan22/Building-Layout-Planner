package com.college.building.building;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BuildingRepository extends JpaRepository<Building, Long> {

    List<Building> findByProjectId(Long projectId);

    boolean existsByTemplateId(Long templateId);
}
