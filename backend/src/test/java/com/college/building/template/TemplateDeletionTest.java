package com.college.building.template;

import com.college.building.TestSupport;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Deleting / archiving templates: owned, in use, built-in and not-owned (rules enforced on the server). */
class TemplateDeletionTest extends TestSupport {

    @Autowired
    TemplateRepository templates;

    private String body(String name) {
        return "{\"name\":\"" + name + "\",\"type\":\"2 BHK\",\"description\":\"d\",\"bedrooms\":2,\"bathrooms\":2,\"width\":9,"
                + "\"length\":9,\"floorHeight\":3,\"color\":\"#8fa8e8\",\"maxFloors\":20}";
    }

    private long create(Browser b, String name) throws Exception {
        MvcResult r = mvc.perform(b.sign(post("/api/templates")).contentType(MediaType.APPLICATION_JSON).content(body(name))).andReturn();
        assertThat(r.getResponse().getStatus()).as(r.getResponse().getContentAsString()).isEqualTo(200);
        return json.readTree(r.getResponse().getContentAsString()).get("id").asLong();
    }

    private String layout(long templateId) {
        return "{\"siteWidth\":120,\"siteLength\":90,\"buildings\":[{\"name\":\"Tower A\",\"templateId\":" + templateId
                + ",\"positionX\":30,\"positionY\":0,\"positionZ\":22,\"rotation\":0,\"numberOfFloors\":5,\"floorHeight\":3,\"unitsPerFloor\":2,"
                + "\"distribution\":[{\"templateId\":" + templateId + ",\"percentage\":100}]}]}";
    }

    private JsonNode fetch(Browser b, long id) throws Exception {
        return json.readTree(mvc.perform(b.get(get("/api/templates/" + id))).andReturn().getResponse().getContentAsString());
    }

    @Test
    void anUnusedOwnTemplateCanBeDeleted() throws Exception {
        Browser owner = signup();
        long id = create(owner, "Disposable");
        JsonNode t = fetch(owner, id);
        assertThat(t.get("deletable").asBoolean()).isTrue();
        assertThat(t.get("usageCount").asInt()).isZero();

        mvc.perform(owner.sign(delete("/api/templates/" + id))).andExpect(status().isNoContent());
        mvc.perform(owner.get(get("/api/templates/" + id))).andExpect(status().isNotFound());
    }

    @Test
    void aTemplateUsedByABuildingIsNotDeletedAndTheReasonNamesTheBuilding() throws Exception {
        Browser owner = signup();
        long id = create(owner, "test 1");
        long project = createProject(owner);
        mvc.perform(putLayout(owner, project, layout(id))).andExpect(status().isOk());

        JsonNode t = fetch(owner, id);
        assertThat(t.get("usageCount").asInt()).isEqualTo(1);
        assertThat(t.get("deletable").asBoolean()).isFalse();
        assertThat(t.get("archivable").asBoolean()).isTrue();

        mvc.perform(owner.sign(delete("/api/templates/" + id)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.allOf(
                        org.hamcrest.Matchers.containsString("Tower A"),
                        org.hamcrest.Matchers.containsString("Archive it instead"))));
        // nothing was removed
        assertThat(templates.findById(id)).isPresent();

        JsonNode usage = json.readTree(mvc.perform(owner.get(get("/api/templates/" + id + "/usage"))).andReturn().getResponse().getContentAsString());
        assertThat(usage.get("count").asInt()).isEqualTo(1);
        assertThat(usage.get("projects").get(0).get("buildings").get(0).asText()).isEqualTo("Tower A");
    }

    @Test
    void archivingHidesATemplateFromTheLibraryButKeepsItForExistingBuildings() throws Exception {
        Browser owner = signup();
        long id = create(owner, "Archive me");
        long project = createProject(owner);
        mvc.perform(putLayout(owner, project, layout(id))).andExpect(status().isOk());

        mvc.perform(owner.sign(post("/api/templates/" + id + "/archive"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.archived").value(true));

        JsonNode library = json.readTree(mvc.perform(owner.get(get("/api/templates").param("q", "archive me"))).andReturn().getResponse().getContentAsString());
        assertThat(library.get("totalElements").asInt()).isZero();
        JsonNode archived = json.readTree(mvc.perform(owner.get(get("/api/templates").param("q", "archive me").param("archived", "true"))).andReturn().getResponse().getContentAsString());
        assertThat(archived.get("totalElements").asInt()).isEqualTo(1);

        // the planner still loads it for the buildings that use it
        JsonNode byIds = json.readTree(mvc.perform(owner.get(get("/api/templates/by-ids?ids=" + id))).andReturn().getResponse().getContentAsString());
        assertThat(byIds.size()).isEqualTo(1);
        mvc.perform(owner.get(get("/api/projects/" + project))).andExpect(status().isOk());

        mvc.perform(owner.sign(post("/api/templates/" + id + "/restore"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.archived").value(false));
        JsonNode back = json.readTree(mvc.perform(owner.get(get("/api/templates").param("q", "archive me"))).andReturn().getResponse().getContentAsString());
        assertThat(back.get("totalElements").asInt()).isEqualTo(1);
    }

    @Test
    void builtInSharedAndForeignTemplatesCannotBeDeletedOrArchived() throws Exception {
        Browser alice = signup();
        Browser bob = signup();
        long aliceTemplate = create(alice, "Alice only");

        // built-in (system key)
        long builtIn = templates.findBySystemKey("default-2bhk").orElseThrow().getId();
        JsonNode t = fetch(alice, builtIn);
        assertThat(t.get("deletable").asBoolean()).isFalse();
        assertThat(t.get("archivable").asBoolean()).isFalse();
        mvc.perform(alice.sign(delete("/api/templates/" + builtIn))).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("Built-in")));
        mvc.perform(alice.sign(post("/api/templates/" + builtIn + "/archive"))).andExpect(status().isForbidden());

        // shared without a system key (legacy rows with no owner)
        Template shared = new Template();
        shared.setName("Legacy shared");
        shared.setType("2 BHK");
        shared.setWidth(9);
        shared.setLength(9);
        shared.setArea(81);
        long sharedId = templates.save(shared).getId();
        mvc.perform(alice.sign(delete("/api/templates/" + sharedId))).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("Shared templates")));
        mvc.perform(alice.sign(post("/api/templates/" + sharedId + "/archive"))).andExpect(status().isForbidden());

        // somebody else's private template looks like it does not exist
        mvc.perform(bob.sign(delete("/api/templates/" + aliceTemplate))).andExpect(status().isNotFound());
        mvc.perform(bob.sign(post("/api/templates/" + aliceTemplate + "/archive"))).andExpect(status().isNotFound());
        mvc.perform(bob.get(get("/api/templates/" + aliceTemplate + "/usage"))).andExpect(status().isNotFound());
        assertThat(templates.findById(aliceTemplate)).isPresent();
    }
}
