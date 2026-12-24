/**
 * Map tiles draped onto a body's globe when you get close (see
 * src/scene/TileLayer.js). Bodies opt in with `surfaceMap: '<id>'`.
 *
 * Tiles must be Web-Mercator (z/x/y, 256 px) and served with CORS headers so
 * they can be used as WebGL textures. To give the Moon or Mars a map, add an
 * entry here with a Web-Mercator tile source and set `surfaceMap` on the body.
 */
export const SURFACE_MAPS = {
  earth: {
    layers: [
      {
        id: 'satellite',
        name: 'Satellite',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        maxZoom: 18,
        attribution: 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community',
        // Transparent labels drawn on top (country/city names, roads at high zoom).
        overlay: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      },
      {
        id: 'streets',
        name: 'Streets',
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        maxZoom: 19,
        attribution: '© OpenStreetMap contributors',
      },
    ],
  },
};
