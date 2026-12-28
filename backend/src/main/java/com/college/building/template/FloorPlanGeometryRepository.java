package com.college.building.template;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface FloorPlanGeometryRepository extends JpaRepository<FloorPlanGeometry, Long> {

    Optional<FloorPlanGeometry> findByTemplateId(Long templateId);

    List<FloorPlanGeometry> findByTemplateIdIn(Collection<Long> templateIds);

    void deleteByTemplateId(Long templateId);
}
