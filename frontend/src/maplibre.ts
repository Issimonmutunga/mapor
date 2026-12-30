// MapLibre 6 looks for its worker next to its own module file. Vite bundles that module,
// so in production the worker would be missing and maps stay blank. Ship it as an asset and point MapLibre at it.
import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

maplibregl.setWorkerUrl(workerUrl)

export { maplibregl }
