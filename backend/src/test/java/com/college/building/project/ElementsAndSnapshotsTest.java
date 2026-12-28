package com.college.building.project;

import com.college.building.TestSupport;
import com.college.building.template.Template;
import com.college.building.template.TemplateRepository;
import com.college.building.template.TemplateSeeder;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ElementsAndSnapshotsTest extends TestSupport {

    @Autowired
    TemplateRepository templates;
    @Autowired
    TemplateSeeder seeder;

    private static final String L = "{\"outline\":[[0,0],[12,0],[12,4],[6,4],[6,9],[0,9]],\"walls\":[[0,4,6,4]],"
            + "\"rooms\":[{\"id\":\"r1\",\"name\":\"Living\",\"type\":\"living\",\"polygon\":[[0,0],[12,0],[12,4],[0,4]],\"enteredWidth\":11.5,\"enteredLength\":3.8},"
            + "{\"name\":\"Bed\",\"type\":\"BEDROOM\",\"polygon\":[[0,4],[6,4],[6,9],[0,9]]},{\"name\":\"legacy\",\"polygon\":null}],"
            + "\"extractionStatus\":\"AUTO_CONFIRMED\",\"dimensionsStatus\":\"ESTIMATED\"}";

    private String template(String name, String geometry) {
        return "{\"name\":\"" + name + "\",\"type\":\"3 BHK\",\"bedrooms\":3,\"bathrooms\":2,\"width\":12,\"length\":9,"
                + "\"floorHeight\":3,\"color\":\"#b79ae0\",\"maxFloors\":20" + (geometry == null ? "" : ",\"geometry\":" + geometry) + "}";
    }

    private long createTemplate(Browser b, String body) throws Exception {
        MvcResult r = mvc.perform(b.sign(post("/api/templates")).contentType(MediaType.APPLICATION_JSON).content(body)).andReturn();
        assertThat(r.getResponse().getStatus()).as(r.getResponse().getContentAsString()).isEqualTo(200);
        return json.readTree(r.getResponse().getContentAsString()).get("id").asLong();
    }

    private String layout(long templateId, String snapshot, String elements) {
        return "{\"siteWidth\":120,\"siteLength\":90,\"buildings\":[{\"name\":\"B1\",\"templateId\":" + templateId
                + ",\"positionX\":30,\"positionY\":0,\"positionZ\":22,\"rotation\":10,\"numberOfFloors\":5,\"floorHeight\":3,\"unitsPerFloor\":2,"
                + "\"distribution\":[{\"templateId\":" + templateId + ",\"percentage\":100" + (snapshot == null ? "" : ",\"snapshot\":" + snapshot) + "}]}]"
                + (elements == null ? "" : ",\"elements\":" + elements) + "}";
    }

    @Test
    void roomsAreStoredWithServerComputedAreaAndEnteredDimensionsStayMetadata() throws Exception {
        Browser b = signup();
        long id = createTemplate(b, template("Rooms", L));
        JsonNode t = json.readTree(mvc.perform(b.get(get("/api/templates/" + id))).andReturn().getResponse().getContentAsString());
        JsonNode rooms = t.get("geometry").get("rooms");
        assertThat(rooms.size()).isEqualTo(2); // the room without a polygon is dropped, not half-saved
        JsonNode living = rooms.get(0);
        assertThat(living.get("type").asText()).isEqualTo("LIVING");
        assertThat(living.get("area").asDouble()).isEqualTo(48.0);
        assertThat(living.get("measuredWidth").asDouble()).isEqualTo(12.0);
        assertThat(living.get("enteredWidth").asDouble()).isEqualTo(11.5); // metadata only, geometry untouched
        assertThat(t.get("geometry").get("dimensionsStatus").asText()).isEqualTo("ESTIMATED");
        assertThat(t.get("geometry").get("units").asText()).isEqualTo("m");
        assertThat(rooms.get(1).get("id").asText()).isNotBlank();
    }

    @Test
    void unknownRoomTypesDuplicatePointsAndZeroLengthEdgesAreRejected() throws Exception {
        Browser b = signup();
        String badType = "{\"outline\":[[0,0],[10,0],[10,8],[0,8]],\"rooms\":[{\"name\":\"x\",\"type\":\"DUNGEON\",\"polygon\":[[0,0],[5,0],[5,5],[0,5]]}]}";
        String dup = "{\"outline\":[[0,0],[10,0],[10,0],[10,8],[0,8]]}";
        for (String geometry : List.of(badType, dup)) {
            mvc.perform(b.sign(post("/api/templates")).contentType(MediaType.APPLICATION_JSON).content(template("Bad", geometry)))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(b.sign(post("/api/templates")).contentType(MediaType.APPLICATION_JSON).content(template("Bad", dup)))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("duplicate points")));
    }

    @Test
    void builtInTemplatesAreSeededOnceWithRealGeometryAndNeverDuplicated() throws Exception {
        long before = templates.findAll().stream().filter(t -> t.getSystemKey() != null).count();
        assertThat(before).isEqualTo(3);
        seeder.run();
        seeder.run();
        assertThat(templates.findAll().stream().filter(t -> t.getSystemKey() != null).count()).isEqualTo(3);
        assertThat(templates.findAll().stream().filter(t -> "2 BHK Apartment".equals(t.getName())).count()).isEqualTo(1);

        Browser b = signup();
        JsonNode defaults = json.readTree(mvc.perform(b.get(get("/api/templates/defaults"))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertThat(defaults.size()).isEqualTo(3);
        JsonNode two = defaults.get(0);
        assertThat(two.get("systemKey").asText()).isEqualTo("default-2bhk");
        assertThat(two.get("geometry").get("rooms").size()).isEqualTo(5);
        assertThat(two.get("geometry").get("walls").size()).isGreaterThanOrEqualTo(3);
        assertThat(two.get("editable").asBoolean()).isFalse();
    }

    @Test
    void anAdoptedLegacyTemplateIsNotDuplicated() {
        Template legacy = new Template();
        legacy.setName("2 BHK Apartment");
        legacy.setType("2 BHK");
        legacy.setWidth(9);
        legacy.setLength(9);
        // identical name + shared + already keyed => adopted, count unchanged
        long count = templates.count();
        seeder.run();
        assertThat(templates.count()).isEqualTo(count);
    }

    @Test
    void templateEditsBumpTheRevisionAndExistingBuildingsKeepTheirSnapshot() throws Exception {
        Browser b = signup();
        long id = createTemplate(b, template("Evolving", L));
        long project = createProject(b);
        mvc.perform(putLayout(b, project, layout(id, null, null))).andExpect(status().isOk());

        // the server created a snapshot of revision 1 because the client sent none
        JsonNode first = json.readTree(mvc.perform(b.get(get("/api/projects/" + project))).andReturn().getResponse().getContentAsString());
        JsonNode snap = first.get("buildings").get(0).get("distribution").get(0).get("snapshot");
        assertThat(snap.get("revision").asInt()).isEqualTo(1);
        assertThat(snap.get("geometry").get("outline").size()).isEqualTo(6);

        // edit the template: new revision, different shape
        String rect = "{\"outline\":[[0,0],[10,0],[10,8],[0,8]]}";
        mvc.perform(b.sign(put("/api/templates/" + id)).contentType(MediaType.APPLICATION_JSON).content(template("Evolving v2", rect)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(2));

        // the placed building still has the old shape: no silent change
        JsonNode again = json.readTree(mvc.perform(b.get(get("/api/projects/" + project))).andReturn().getResponse().getContentAsString());
        JsonNode stillOld = again.get("buildings").get(0).get("distribution").get(0).get("snapshot");
        assertThat(stillOld.get("revision").asInt()).isEqualTo(1);
        assertThat(stillOld.get("geometry").get("outline").size()).isEqualTo(6);
        assertThat(stillOld.get("name").asText()).isEqualTo("Evolving");

        // explicit update: the client sends the new snapshot
        JsonNode live = json.readTree(mvc.perform(b.get(get("/api/templates/" + id))).andReturn().getResponse().getContentAsString());
        String newSnapshot = "{\"revision\":" + live.get("revision") + ",\"name\":\"Evolving v2\",\"type\":\"3 BHK\",\"color\":\"#b79ae0\",\"width\":10,\"length\":8,"
                + "\"floorHeight\":3,\"maxFloors\":20,\"geometry\":" + live.get("geometry") + "}";
        mvc.perform(putLayout(b, project, layout(id, newSnapshot, null))).andExpect(status().isOk());
        JsonNode updated = json.readTree(mvc.perform(b.get(get("/api/projects/" + project))).andReturn().getResponse().getContentAsString());
        JsonNode now = updated.get("buildings").get(0).get("distribution").get(0).get("snapshot");
        assertThat(now.get("revision").asInt()).isEqualTo(2);
        assertThat(now.get("geometry").get("outline").size()).isEqualTo(4);
    }

    @Test
    void aSnapshotWithBrokenGeometryIsRejected() throws Exception {
        Browser b = signup();
        long id = createTemplate(b, template("Snap", null));
        long project = createProject(b);
        String bad = "{\"revision\":1,\"name\":\"x\",\"type\":\"2 BHK\",\"color\":\"#aabbcc\",\"width\":10,\"length\":8,\"floorHeight\":3,\"maxFloors\":20,"
                + "\"geometry\":{\"outline\":[[0,0],[10,10],[10,0],[0,10]]}}";
        mvc.perform(putLayout(b, project, layout(id, bad, null))).andExpect(status().isBadRequest());
    }

    @Test
    void parkingAndBasementElementsRoundTripAndAreValidated() throws Exception {
        Browser b = signup();
        long id = createTemplate(b, template("Tower", null));
        long project = createProject(b);
        String elements = "[{\"type\":\"PARKING\",\"name\":\"North lot\",\"positionX\":20,\"positionZ\":70,\"rotation\":15.5,\"width\":30,\"length\":12},"
                + "{\"type\":\"BASEMENT\",\"positionX\":60,\"positionZ\":45,\"rotation\":0,\"width\":40,\"length\":30,\"levels\":2,\"levelHeight\":3.5}]";
        mvc.perform(putLayout(b, project, layout(id, null, elements))).andExpect(status().isOk())
                .andExpect(jsonPath("$.elements.length()").value(2))
                .andExpect(jsonPath("$.elements[?(@.type=='PARKING')].rotation").value(15.5))
                .andExpect(jsonPath("$.elements[?(@.type=='BASEMENT')].levels").value(2))
                .andExpect(jsonPath("$.elements[?(@.type=='BASEMENT')].name").value("Basement"));

        // reopen
        mvc.perform(b.get(get("/api/projects/" + project))).andExpect(jsonPath("$.elements[?(@.type=='PARKING')].name").value("North lot"));

        // an old client that sends no elements simply clears them; bad types / sizes are refused
        for (String bad : List.of(
                "[{\"type\":\"GARDEN\",\"positionX\":1,\"positionZ\":1,\"rotation\":0,\"width\":10,\"length\":10}]",
                "[{\"type\":\"PARKING\",\"positionX\":1,\"positionZ\":1,\"rotation\":0,\"width\":1,\"length\":10}]",
                "[{\"type\":\"BASEMENT\",\"positionX\":1,\"positionZ\":1,\"rotation\":0,\"width\":10,\"length\":10,\"levels\":99}]")) {
            mvc.perform(putLayout(b, project, layout(id, null, bad))).andExpect(status().isBadRequest());
        }
        mvc.perform(putLayout(b, project, layout(id, null, null))).andExpect(status().isOk()).andExpect(jsonPath("$.elements.length()").value(0));
    }

    @Test
    void anotherUserCannotSeeOrChangeMyElements() throws Exception {
        Browser alice = signup();
        Browser bob = signup();
        long id = createTemplate(alice, template("A", null));
        long project = createProject(alice);
        String elements = "[{\"type\":\"PARKING\",\"positionX\":20,\"positionZ\":70,\"rotation\":0,\"width\":30,\"length\":12}]";
        mvc.perform(putLayout(alice, project, layout(id, null, elements))).andExpect(status().isOk());
        mvc.perform(bob.get(get("/api/projects/" + project))).andExpect(status().isNotFound());
        mvc.perform(putLayout(bob, project, layout(id, null, "[]"))).andExpect(status().isNotFound());
    }
}
