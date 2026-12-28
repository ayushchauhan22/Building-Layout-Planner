package com.college.building.template;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Server-side checks and normalisation of client-supplied geometry. The client is never trusted. */
final class GeometryRules {

    static final double MAX_COORDINATE = 2000;
    static final double MIN_UNIT_SIZE = 2;      // metres
    static final double MIN_AREA = 4;           // m2
    static final double MIN_WALL_LENGTH = 0.1;  // metres, shorter segments are noise
    static final double MIN_EDGE = 0.05;        // metres, shorter outline edges are duplicate points
    static final Set<String> ROOM_TYPES = Set.of("BEDROOM", "KITCHEN", "LIVING", "BATHROOM", "BALCONY", "STUDY", "CORRIDOR", "OTHER");

    private GeometryRules() {
    }

    /** Normalised geometry: translated so the outline's bounding box starts at (0, 0). */
    record Normalised(double[][] outline, double[][] walls, List<GeometryDto.Room> rooms,
                      double width, double length, double area) {
    }

    static Normalised normalise(GeometryDto dto) {
        double[][] outline = dto.outline();
        if (outline == null || outline.length < 3) {
            throw new IllegalArgumentException("The outline needs at least 3 points");
        }
        double minX = Double.MAX_VALUE, minY = Double.MAX_VALUE, maxX = -Double.MAX_VALUE, maxY = -Double.MAX_VALUE;
        for (double[] point : outline) {
            if (point == null || point.length != 2) {
                throw new IllegalArgumentException("Every outline point needs an x and a y");
            }
            checkPoint(point[0], point[1], "outline");
            minX = Math.min(minX, point[0]);
            minY = Math.min(minY, point[1]);
            maxX = Math.max(maxX, point[0]);
            maxY = Math.max(maxY, point[1]);
        }
        double width = maxX - minX;
        double length = maxY - minY;
        if (width < MIN_UNIT_SIZE || length < MIN_UNIT_SIZE) {
            throw new IllegalArgumentException("The footprint must be at least " + MIN_UNIT_SIZE + " m in both directions");
        }
        if (width > 200 || length > 200) {
            throw new IllegalArgumentException("The footprint is unrealistically large (over 200 m). Check the scale.");
        }

        double[][] shifted = new double[outline.length][];
        for (int i = 0; i < outline.length; i++) {
            shifted[i] = new double[]{round(outline[i][0] - minX), round(outline[i][1] - minY)};
        }
        for (int i = 0; i < shifted.length; i++) {
            double[] a = shifted[i];
            double[] b = shifted[(i + 1) % shifted.length];
            if (Math.hypot(a[0] - b[0], a[1] - b[1]) < MIN_EDGE) {
                throw new IllegalArgumentException("The outline has duplicate points or a zero-length edge (corner " + (i + 1) + ")");
            }
        }
        if (selfIntersects(shifted)) {
            throw new IllegalArgumentException("The outline crosses itself");
        }
        double area = Math.abs(signedArea(shifted));
        if (area < MIN_AREA) {
            throw new IllegalArgumentException("The footprint area is too small");
        }

        List<double[]> walls = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        if (dto.walls() != null) {
            for (double[] wall : dto.walls()) {
                if (wall == null || wall.length != 4) {
                    throw new IllegalArgumentException("Every wall needs 4 numbers");
                }
                for (int i = 0; i < 4; i += 2) {
                    checkPoint(wall[i], wall[i + 1], "wall");
                }
                if (Math.hypot(wall[2] - wall[0], wall[3] - wall[1]) >= MIN_WALL_LENGTH) {
                    double[] shiftedWall = {round(wall[0] - minX), round(wall[1] - minY), round(wall[2] - minX), round(wall[3] - minY)};
                    // the same wall listed twice (in either direction) is kept once
                    String key = shiftedWall[0] + "," + shiftedWall[1] + "," + shiftedWall[2] + "," + shiftedWall[3];
                    String reverse = shiftedWall[2] + "," + shiftedWall[3] + "," + shiftedWall[0] + "," + shiftedWall[1];
                    if (seen.contains(key) || seen.contains(reverse)) {
                        continue;
                    }
                    seen.add(key);
                    walls.add(shiftedWall);
                }
            }
        }

        List<GeometryDto.Room> rooms = new ArrayList<>();
        if (dto.rooms() != null) {
            int index = 0;
            for (GeometryDto.Room room : dto.rooms()) {
                if (room == null || room.polygon() == null || room.polygon().length < 3) {
                    continue; // legacy or incomplete rooms are dropped, never half-saved
                }
                double[][] polygon = new double[room.polygon().length][];
                double rMinX = Double.MAX_VALUE, rMinY = Double.MAX_VALUE, rMaxX = -Double.MAX_VALUE, rMaxY = -Double.MAX_VALUE;
                for (int i = 0; i < polygon.length; i++) {
                    double[] p = room.polygon()[i];
                    if (p == null || p.length != 2) {
                        throw new IllegalArgumentException("Every room point needs an x and a y");
                    }
                    checkPoint(p[0], p[1], "room");
                    polygon[i] = new double[]{round(p[0] - minX), round(p[1] - minY)};
                    rMinX = Math.min(rMinX, polygon[i][0]);
                    rMinY = Math.min(rMinY, polygon[i][1]);
                    rMaxX = Math.max(rMaxX, polygon[i][0]);
                    rMaxY = Math.max(rMaxY, polygon[i][1]);
                }
                // an empty type is legitimate: the room is "Unassigned" (the user does not have to label every region)
                String type = room.type() == null ? "" : room.type().trim().toUpperCase();
                if (!type.isEmpty() && !ROOM_TYPES.contains(type)) {
                    throw new IllegalArgumentException("Unknown room type: " + room.type());
                }
                String name = room.name() == null ? "" : room.name().trim();
                rooms.add(new GeometryDto.Room(
                        room.id() == null || room.id().isBlank() ? "r" + (++index) : room.id(),
                        name, type, polygon,
                        round(Math.abs(signedArea(polygon))), round(rMaxX - rMinX), round(rMaxY - rMinY),
                        positive(room.enteredWidth()), positive(room.enteredLength())));
            }
        }
        return new Normalised(shifted, walls.toArray(new double[0][]), rooms, round(width), round(length), round(area));
    }

    private static Double positive(Double value) {
        if (value == null || !Double.isFinite(value) || value <= 0 || value > 500) {
            return null;
        }
        return round(value);
    }

    static double signedArea(double[][] polygon) {
        double sum = 0;
        for (int i = 0; i < polygon.length; i++) {
            double[] a = polygon[i];
            double[] b = polygon[(i + 1) % polygon.length];
            sum += a[0] * b[1] - b[0] * a[1];
        }
        return sum / 2;
    }

    static boolean selfIntersects(double[][] polygon) {
        int n = polygon.length;
        for (int i = 0; i < n; i++) {
            double[] a1 = polygon[i];
            double[] a2 = polygon[(i + 1) % n];
            for (int j = i + 1; j < n; j++) {
                // neighbouring edges share a vertex and are allowed to touch there
                if (j == i + 1 || (i == 0 && j == n - 1)) {
                    continue;
                }
                if (segmentsCross(a1, a2, polygon[j], polygon[(j + 1) % n])) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean segmentsCross(double[] p1, double[] p2, double[] p3, double[] p4) {
        double d1 = cross(p3, p4, p1);
        double d2 = cross(p3, p4, p2);
        double d3 = cross(p1, p2, p3);
        double d4 = cross(p1, p2, p4);
        if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
            return true;
        }
        return (d1 == 0 && onSegment(p3, p4, p1)) || (d2 == 0 && onSegment(p3, p4, p2))
                || (d3 == 0 && onSegment(p1, p2, p3)) || (d4 == 0 && onSegment(p1, p2, p4));
    }

    private static double cross(double[] a, double[] b, double[] c) {
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    }

    private static boolean onSegment(double[] a, double[] b, double[] p) {
        return Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0])
                && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
    }

    private static void checkPoint(double x, double y, String what) {
        if (!Double.isFinite(x) || !Double.isFinite(y) || Math.abs(x) > MAX_COORDINATE || Math.abs(y) > MAX_COORDINATE) {
            throw new IllegalArgumentException("A " + what + " coordinate is not a valid number");
        }
    }

    private static double round(double value) {
        return Math.round(value * 1000.0) / 1000.0;
    }
}
