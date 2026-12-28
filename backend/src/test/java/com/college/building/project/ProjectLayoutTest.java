package com.college.building.project;

import com.college.building.TestSupport;
import com.college.building.template.Template;
import com.college.building.template.TemplateRepository;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ProjectLayoutTest extends TestSupport {

    @Autowired
    TemplateRepository templates;
    @Autowired
    ProjectRepository projects;

    private List<Long> sharedTemplateIds() {
        return templates.findAll().stream().filter(t -> t.getOwner() == null).map(Template::getId).limit(3).toList();
    }

    private String layout(double rotation, String distribution) {
        long t1 = sharedTemplateIds().get(0);
        return "{\"siteWidth\":120,\"siteLength\":90,\"buildings\":[{\"name\":\"B1\",\"templateId\":" + t1
                + ",\"positionX\":30.5,\"positionY\":0,\"positionZ\":22,\"rotation\":" + rotation
                + ",\"numberOfFloors\":7,\"floorHeight\":3.2,\"unitsPerFloor\":4,\"distribution\":" + distribution + "}]}";
    }

    @Test
    void layoutRoundTripKeepsArbitraryRotationFloorsSiteAndMix() throws Exception {
        Browser browser = signup();
        long project = createProject(browser);
        List<Long> ids = sharedTemplateIds();
        String mix = "[{\"templateId\":" + ids.get(0) + ",\"percentage\":70},{\"templateId\":" + ids.get(1) + ",\"percentage\":30}]";

        mvc.perform(putLayout(browser, project, layout(37.5, mix))).andExpect(status().isOk());

        MvcResult reopened = mvc.perform(browser.get(get("/api/projects/" + project))).andExpect(status().isOk()).andReturn();
        JsonNode node = json.readTree(reopened.getResponse().getContentAsString());
        assertThat(node.get("siteWidth").asDouble()).isEqualTo(120);
        assertThat(node.get("siteLength").asDouble()).isEqualTo(90);
        JsonNode b = node.get("buildings").get(0);
        assertThat(b.get("rotation").asDouble()).isEqualTo(37.5);
        assertThat(b.get("positionX").asDouble()).isEqualTo(30.5);
        assertThat(b.get("numberOfFloors").asInt()).isEqualTo(7);
        assertThat(b.get("floorHeight").asDouble()).isEqualTo(3.2);
        assertThat(b.get("distribution").size()).isEqualTo(2);
        assertThat(b.get("distribution").get(0).get("templateId").asLong()).isEqualTo(ids.get(0));
        assertThat(b.get("distribution").get(0).get("percentage").asInt()).isEqualTo(70);

        // negative / over-360 angles are normalised
        mvc.perform(putLayout(browser, project, layout(-90, "[{\"templateId\":" + ids.get(0) + ",\"percentage\":100}]")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.buildings[0].rotation").value(270.0));
    }

    @Test
    void mixThatIsNotExactly100PercentIsRejectedByTheServer() throws Exception {
        Browser browser = signup();
        long project = createProject(browser);
        List<Long> ids = sharedTemplateIds();
        String below = "[{\"templateId\":" + ids.get(0) + ",\"percentage\":60},{\"templateId\":" + ids.get(1) + ",\"percentage\":30}]";
        String above = "[{\"templateId\":" + ids.get(0) + ",\"percentage\":60},{\"templateId\":" + ids.get(1) + ",\"percentage\":50}]";
        String negative = "[{\"templateId\":" + ids.get(0) + ",\"percentage\":110},{\"templateId\":" + ids.get(1) + ",\"percentage\":-10}]";
        String duplicate = "[{\"templateId\":" + ids.get(0) + ",\"percentage\":50},{\"templateId\":" + ids.get(0) + ",\"percentage\":50}]";

        for (String mix : List.of(below, above, negative, duplicate)) {
            mvc.perform(putLayout(browser, project, layout(0, mix))).andExpect(status().isBadRequest());
        }
        // a failed save must not wipe the stored layout
        mvc.perform(browser.get(get("/api/projects/" + project))).andExpect(status().isOk());
    }

    @Test
    void aBuildingCannotReferenceAnotherUsersPrivateTemplate() throws Exception {
        Browser alice = signup();
        Browser bob = signup();
        MvcResult created = mvc.perform(alice.sign(post("/api/templates")).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Private\",\"type\":\"2 BHK\",\"bedrooms\":2,\"bathrooms\":2,\"width\":9,\"length\":9,"
                        + "\"floorHeight\":3,\"color\":\"#8fa8e8\",\"maxFloors\":20}")).andReturn();
        long privateId = json.readTree(created.getResponse().getContentAsString()).get("id").asLong();

        long bobProject = createProject(bob);
        String mix = "[{\"templateId\":" + privateId + ",\"percentage\":100}]";
        mvc.perform(putLayout(bob, bobProject, layout(0, mix))).andExpect(status().isNotFound());

        // Alice can use her own template
        long aliceProject = createProject(alice);
        mvc.perform(putLayout(alice, aliceProject, layout(0, mix))).andExpect(status().isOk());
    }

    @Test
    void projectDatesAreHonestEvenForOldRowsWithMissingTimestamps() throws Exception {
        Browser browser = signup();
        long id = createProject(browser);

        // an old row: updated_at was never filled in -> falls back to created_at
        Project project = projects.findById(id).orElseThrow();
        project.setUpdatedAt(null);
        projects.save(project);
        JsonNode list = json.readTree(mvc.perform(browser.get(get("/api/projects"))).andReturn().getResponse().getContentAsString());
        JsonNode row = list.get(0);
        assertThat(row.get("updatedAt").isNull()).isFalse();
        assertThat(row.get("updatedAt").asText()).endsWith("Z");
        assertThat(row.get("updatedAt").asText()).doesNotStartWith("1970");

        // an epoch value stored by an old bug is treated as missing too (falls back to created_at, never 1970)
        project = projects.findById(id).orElseThrow();
        project.setUpdatedAt(LocalDateTime.of(1970, 1, 1, 0, 0));
        projects.save(project);
        row = json.readTree(mvc.perform(browser.get(get("/api/projects"))).andReturn().getResponse().getContentAsString()).get(0);
        assertThat(row.get("updatedAt").asText()).doesNotStartWith("1970");
        assertThat(row.get("updatedAt").asText()).isEqualTo(row.get("createdAt").asText());
    }

    @Test
    void savingMovesTheUpdatedTimestampForward() throws Exception {
        Browser browser = signup();
        long id = createProject(browser);
        Project project = projects.findById(id).orElseThrow();
        project.setUpdatedAt(LocalDateTime.now().minusDays(3));
        projects.save(project);

        List<Long> ids = sharedTemplateIds();
        mvc.perform(putLayout(browser, id, layout(0, "[{\"templateId\":" + ids.get(0) + ",\"percentage\":100}]")))
                .andExpect(status().isOk());
        JsonNode row = json.readTree(mvc.perform(browser.get(get("/api/projects"))).andReturn().getResponse().getContentAsString()).get(0);
        assertThat(java.time.Instant.parse(row.get("updatedAt").asText()))
                .isAfter(java.time.Instant.now().minusSeconds(60));
        assertThat(row.get("buildingCount").asInt()).isEqualTo(1);
        assertThat(row.get("floorCount").asInt()).isEqualTo(7);
    }
}
