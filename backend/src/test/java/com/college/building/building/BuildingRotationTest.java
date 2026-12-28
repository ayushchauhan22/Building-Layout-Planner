package com.college.building.building;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import static org.assertj.core.api.Assertions.assertThat;

// Rows written before arbitrary rotation existed only have the legacy whole-degree `rotation` column.
class BuildingRotationTest {

    @Test
    void legacyRowsFallBackToTheOldRotationColumn() {
        Building legacy = new Building();
        ReflectionTestUtils.setField(legacy, "rotation", 270);
        assertThat(legacy.getRotation()).isEqualTo(270.0);
    }

    @Test
    void newRotationIsStoredWithFullPrecisionAndNormalised() {
        Building building = new Building();
        building.setRotation(37.25);
        assertThat(building.getRotation()).isEqualTo(37.25);
        building.setRotation(-90);
        assertThat(building.getRotation()).isEqualTo(270.0);
        building.setRotation(725.5);
        assertThat(building.getRotation()).isEqualTo(5.5);
        // the legacy column is kept in step (rounded) so an older build of the app still reads something sensible
        assertThat((int) ReflectionTestUtils.getField(building, "rotation")).isEqualTo(6);
    }
}
