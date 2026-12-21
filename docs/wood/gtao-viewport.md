# GTAO (viewport only)

- Environment > Display has GTAO (contact occlusion) and intensity controls. Default OFF; not part of the project JSON or FBX. The original direct render is unchanged when disabled.
- Uses the existing pinned Three.js 0.170 GTAOPass with half-resolution buffers, 0.50m radius and 24 samples, followed by Poisson denoising and display-space occlusion compositing. The OFF path allocates no render targets; turning OFF disposes the resources. Original sky gradient and tonemapping remain unchanged.
- The depth/normal pass preserves trunk skinning and the wind-specific vertex deformation for trunks/leaves, and excludes sky and decorative helpers. It restores all temporary materials, scene background and render state. UV checker and wireframe diagnostic modes bypass the effect. If the GPU cannot create the necessary targets the setting returns to OFF.
- The offline build bundles the pinned GTAOPass named-import addon dependency graph; the web build uses the same pinned Three.js modules. No external material maps or shader code are exported.

## Verification (2026-12-21, NucBox_M7)
- Real offline app, Pine seed 7 / 60 years / prune 40: 375,180 triangles, 226,887 vertices, original skinning and material; OFF -> ON -> OFF rendered pixels byte-equal for both OFF captures. JSON and mesh counts unchanged, and buffers allocated only on ON. 900x1050 viewport -> 450x525 AO, resize 750x850 -> 375x425. UV/wireframe bypass. 
- Cherry seed 7784 / 50, 441,682 triangles / 285,129 vertices, wind and leaves ON: real app rendered without shader errors; materials and normal-pass scene state restored. JSON unchanged.
- Web build tested with pinned local module copies routed in the browser; GTAO renders and original material/save state preserved. Build both editions OK, offline 14.09 MiB (prior 14.03). Actual FPS/GPU cost varies by device; a hardware benchmark has not been established.
