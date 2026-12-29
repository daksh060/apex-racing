import * as T from 'three';

export interface WheelConfig { readonly radius: number; readonly width: number; readonly offRoad: boolean; readonly rimStyle: 'forged-y' | 'deep-dish' | 'rally-beadlock'; readonly accent: number }
export interface WheelCorner {
  readonly suspensionPivot: T.Group;
  readonly steeringPivot: T.Group;
  readonly spinPivot: T.Group;
  readonly rotor: T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
  readonly brakeGlow: T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>;
  readonly caliper: T.Group;
  readonly upperArm: T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
  readonly lowerArm: T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;
  readonly shock: T.Group;
  readonly radius: number;
  readonly compression: number;
}

export interface WheelMaterials {
  readonly tire: T.MeshStandardMaterial;
  readonly tread: T.MeshStandardMaterial;
  readonly rim: T.MeshPhysicalMaterial;
  readonly darkMetal: T.MeshStandardMaterial;
  readonly rotor: T.MeshStandardMaterial;
  readonly caliper: T.MeshStandardMaterial;
  readonly glow: T.MeshBasicMaterial;
  readonly spring: T.MeshStandardMaterial;
  readonly accent: T.MeshStandardMaterial;
}

export function createWheelMaterials(config: WheelConfig): WheelMaterials {
  const tireCanvas = document.createElement('canvas'); tireCanvas.width = 256; tireCanvas.height = 128;
  const ctx = tireCanvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is required for tyre sidewall textures');
  ctx.fillStyle = '#202428'; ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#30363a'; ctx.lineWidth = 2;
  for (let x = -128; x < 384; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 38, 128); ctx.stroke(); }
  ctx.strokeStyle = '#41484a'; ctx.lineWidth = 1;
  for (let y = 10; y < 128; y += 12) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
  const map = new T.CanvasTexture(tireCanvas); map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping; map.repeat.set(2, 1); map.anisotropy = 4;
  const tire = new T.MeshStandardMaterial({ color: 0xffffff, map, roughness: .88, metalness: 0 });
  const tread = new T.MeshStandardMaterial({ color: config.offRoad ? 0x262b2c : 0x171b1e, roughness: .94 });
  const rim = new T.MeshPhysicalMaterial({ color: config.rimStyle === 'rally-beadlock' ? 0x787c7b : 0xb7bdc1,
    metalness: .92, roughness: .2, clearcoat: .38, clearcoatRoughness: .12, anisotropy: .65 });
  const darkMetal = new T.MeshStandardMaterial({ color: 0x20272b, metalness: .78, roughness: .32 });
  const rotor = new T.MeshStandardMaterial({ color: 0x61696c, metalness: .82, roughness: .32 });
  const caliper = new T.MeshStandardMaterial({ color: 0xb92424, metalness: .3, roughness: .3 });
  const glow = new T.MeshBasicMaterial({ color: 0x35120b, toneMapped: false });
  const spring = new T.MeshStandardMaterial({ color: config.accent, metalness: .63, roughness: .26 });
  const accent = new T.MeshStandardMaterial({ color: config.accent, metalness: .72, roughness: .24 });
  return { tire, tread, rim, darkMetal, rotor, caliper, glow, spring, accent };
}

function tubeBetween(a: T.Vector3, b: T.Vector3, radius: number, radial = 10): T.BufferGeometry {
  const delta = b.clone().sub(a), length = delta.length();
  const geometry = new T.CylinderGeometry(radius * .94, radius, Math.max(1e-4, length), radial, 1);
  geometry.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.normalize()));
  geometry.translate((a.x + b.x) * .5, (a.y + b.y) * .5, (a.z + b.z) * .5);
  return geometry;
}

function spokeGeometry(depth: number, radius: number, split: boolean): T.ExtrudeGeometry {
  const shape = new T.Shape();
  if (split) {
    shape.moveTo(-.11, .08); shape.lineTo(-.2, radius * .31); shape.lineTo(-.09, radius * .92);
    shape.lineTo(.015, radius * .83); shape.lineTo(.045, radius * .31); shape.lineTo(.11, .07); shape.closePath();
    shape.moveTo(.13, .06); shape.lineTo(.23, radius * .29); shape.lineTo(.25, radius * .78);
    shape.lineTo(.36, radius * .89); shape.lineTo(.37, radius * .24); shape.lineTo(.22, .04); shape.closePath();
  } else {
    shape.moveTo(-.19, .04); shape.lineTo(-.24, radius * .22); shape.lineTo(-.125, radius * .96);
    shape.lineTo(.125, radius * .96); shape.lineTo(.24, radius * .22); shape.lineTo(.19, .04); shape.closePath();
  }
  const geometry = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSegments: 2, bevelSize: .035, bevelThickness: .024 });
  geometry.translate(0, 0, -depth * .5); geometry.computeVertexNormals(); geometry.computeBoundingSphere(); return geometry;
}

export function createWheelCorner(parent: T.Object3D, materials: WheelMaterials, config: WheelConfig,
  x: number, z: number, isFront: boolean): WheelCorner {
  const radius = config.radius, width = config.width;
  const suspensionPivot = new T.Group(); suspensionPivot.position.set(x, radius, z); suspensionPivot.name = `${isFront ? 'front' : 'rear'} wheel suspension`;
  parent.add(suspensionPivot);
  const steeringPivot = new T.Group(); steeringPivot.name = 'steering knuckle'; suspensionPivot.add(steeringPivot);
  const wheelCenter = new T.Group(); wheelCenter.name = 'wheel spin'; steeringPivot.add(wheelCenter);
  const tireProfile = new T.LatheGeometry([
    new T.Vector2(radius * .63, -width * .44), new T.Vector2(radius * .72, -width * .5),
    new T.Vector2(radius * .91, -width * .48), new T.Vector2(radius, -width * .32),
    new T.Vector2(radius * 1.025, -width * .16), new T.Vector2(radius * 1.03, width * .16),
    new T.Vector2(radius, width * .32), new T.Vector2(radius * .91, width * .48),
    new T.Vector2(radius * .72, width * .5), new T.Vector2(radius * .63, width * .44),
  ], 64);
  tireProfile.rotateZ(Math.PI / 2); tireProfile.computeVertexNormals();
  const tire = new T.Mesh(tireProfile, materials.tire); tire.name = 'profiled radial tyre'; tire.castShadow = true; tire.receiveShadow = true;
  wheelCenter.add(tire);
  const rimRadius = radius * .68, sideX = width * .27;
  const barrel = new T.LatheGeometry([
    new T.Vector2(rimRadius * .86, -width * .32), new T.Vector2(rimRadius * .97, -width * .3),
    new T.Vector2(rimRadius, -width * .25), new T.Vector2(rimRadius, width * .25),
    new T.Vector2(rimRadius * .97, width * .3), new T.Vector2(rimRadius * .86, width * .32),
  ], 40);
  barrel.rotateZ(Math.PI / 2); wheelCenter.add(new T.Mesh(barrel, materials.rim));
  const diskRadius = radius * .48;
  const rotor = new T.Mesh(new T.CylinderGeometry(diskRadius, diskRadius, width * .055, 48), materials.rotor);
  rotor.rotation.z = Math.PI / 2; rotor.position.x = sideX * .28; rotor.castShadow = rotor.receiveShadow = true; wheelCenter.add(rotor);
  const brakeGlow = new T.Mesh(new T.CylinderGeometry(diskRadius * .98, diskRadius * .98, width * .018, 48), materials.glow);
  brakeGlow.rotation.z = Math.PI / 2; brakeGlow.position.x = sideX * .31; brakeGlow.visible = false; wheelCenter.add(brakeGlow);
  const spokeCount = config.rimStyle === 'rally-beadlock' ? 8 : 10;
  const spokeGeo = spokeGeometry(width * .22, rimRadius, config.rimStyle !== 'rally-beadlock');
  for (const face of [-1, 1]) {
    const faceX = face * sideX;
    for (let i = 0; i < spokeCount; i++) {
      const angle = i * Math.PI * 2 / spokeCount;
      const mesh = new T.Mesh(spokeGeo, i % 2 ? materials.accent : materials.rim);
      mesh.rotation.x = angle; mesh.position.x = faceX; mesh.position.y = Math.sin(angle) * rimRadius * .05;
      mesh.position.z = Math.cos(angle) * rimRadius * .05; mesh.castShadow = true; wheelCenter.add(mesh);
    }
    const lip = new T.Mesh(new T.TorusGeometry(rimRadius * .93, radius * .032, 10, 48), materials.rim);
    lip.rotation.y = Math.PI / 2; lip.position.x = faceX; wheelCenter.add(lip);
    const hub = new T.Mesh(new T.CylinderGeometry(radius * .15, radius * .18, width * .32, 24), materials.darkMetal);
    hub.rotation.z = Math.PI / 2; hub.position.x = faceX; wheelCenter.add(hub);
    const lock = new T.Mesh(new T.CylinderGeometry(radius * .11, radius * .12, width * .37, 12), materials.accent);
    lock.rotation.z = Math.PI / 2; lock.position.x = faceX * 1.08; wheelCenter.add(lock);
    const cap = new T.Mesh(new T.SphereGeometry(radius * .105, 20, 12), materials.darkMetal);
    cap.position.x = faceX * 1.33; wheelCenter.add(cap);
    if (config.rimStyle === 'rally-beadlock') {
      const bead = new T.Mesh(new T.TorusGeometry(rimRadius * .94, .025, 8, 48), materials.darkMetal);
      bead.rotation.y = Math.PI / 2; bead.position.x = faceX * 1.07; wheelCenter.add(bead);
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8, fastener = new T.Mesh(new T.SphereGeometry(.033, 8, 6), materials.accent);
        fastener.position.set(faceX * 1.1, Math.sin(a) * rimRadius * .94, Math.cos(a) * rimRadius * .94); wheelCenter.add(fastener);
      }
    }
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, hole = new T.Mesh(new T.CylinderGeometry(.023, .023, width * .075, 8), materials.darkMetal);
      hole.rotation.set(a, 0, Math.PI / 2); hole.position.set(faceX * .36, Math.sin(a) * diskRadius * .76, Math.cos(a) * diskRadius * .76); wheelCenter.add(hole);
    }
  }
  if (config.offRoad) {
    const block = new T.BoxGeometry(radius * .21, .095, width * .22);
    const tread = new T.InstancedMesh(block, materials.tread, 64); tread.name = 'individual rally tread lugs';
    const dummy = new T.Object3D();
    for (let i = 0; i < 64; i++) {
      const angle = i / 64 * Math.PI * 2, row = i % 4, axleY = radius * 1.018;
      dummy.position.set((row - 1.5) * width * .19, Math.sin(angle) * axleY, Math.cos(angle) * axleY);
      dummy.rotation.set(angle + (row % 2) * .12, 0, 0); dummy.updateMatrix(); tread.setMatrixAt(i, dummy.matrix);
    }
    tread.instanceMatrix.needsUpdate = true; wheelCenter.add(tread);
  } else {
    for (const r of [.83, .96]) {
      const groove = new T.Mesh(new T.TorusGeometry(radius * r, .012, 4, 64), materials.tread);
      groove.rotation.y = Math.PI / 2; wheelCenter.add(groove);
    }
    for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16, y = Math.sin(a) * radius * 1.02, zz = Math.cos(a) * radius * 1.02;
      const tread = new T.Mesh(new T.BoxGeometry(.025, .045, width * .28), materials.tread);
      tread.position.set(0, y, zz); tread.rotation.x = -a; wheelCenter.add(tread);
    }
  }
  const caliper = new T.Group(); caliper.name = 'fixed six-piston brake caliper';
  const caliperBody = new T.Mesh(new T.ExtrudeGeometry((() => {
    const s = new T.Shape(); s.moveTo(-.19, -.25); s.lineTo(.15, -.3); s.lineTo(.25, -.16);
    s.lineTo(.24, .2); s.lineTo(.1, .3); s.lineTo(-.18, .25); s.closePath(); return s;
  })(), { depth: width * .18, bevelEnabled: true, bevelSegments: 2, bevelSize: .035, bevelThickness: .035 }), materials.caliper);
  caliperBody.rotation.y = Math.PI / 2; caliperBody.position.set(sideX * .28, diskRadius * .54, -diskRadius * .68);
  caliper.add(caliperBody);
  for (let i = 0; i < 6; i++) {
    const piston = new T.Mesh(new T.SphereGeometry(.065, 12, 8), materials.accent);
    piston.position.set(sideX * .36, diskRadius * .48, -diskRadius * .68 + (i % 3 - 1) * .13); caliper.add(piston);
  }
  steeringPivot.add(caliper);
  const upperHub = new T.Vector3(x < 0 ? -.1 : .1, radius * .08, 0);
  const upperFrame = new T.Vector3(x < 0 ? -width * .72 : width * .72, radius * .49, -.11);
  const lowerHub = new T.Vector3(x < 0 ? -.12 : .12, -radius * .24, 0);
  const lowerFrame = new T.Vector3(x < 0 ? -width * .82 : width * .82, -radius * .25, .05);
  const armMaterial = materials.darkMetal;
  const upperArm = new T.Mesh(tubeBetween(upperHub, upperFrame, .052), armMaterial); steeringPivot.add(upperArm);
  const lowerArm = new T.Mesh(tubeBetween(lowerHub, lowerFrame, .062), armMaterial); steeringPivot.add(lowerArm);
  const shock = new T.Group(); shock.name = 'coil-over suspension';
  shock.position.set(x < 0 ? -width * .42 : width * .42, -.02 * radius, -.06); steeringPivot.add(shock);
  const shockA = new T.Vector3(0, -radius * .53, 0), shockB = new T.Vector3(0, radius * .26, .12);
  const damper = new T.Mesh(tubeBetween(shockA, shockB, .071), materials.darkMetal); shock.add(damper);
  const coilCurve = new T.CatmullRomCurve3(Array.from({ length: 65 }, (_, i) => {
    const t = i / 64, a = t * Math.PI * 11;
    return new T.Vector3(Math.sin(a) * .115, -radius * .46 + t * radius * .67, Math.cos(a) * .115);
  }));
  shock.add(new T.Mesh(new T.TubeGeometry(coilCurve, 112, .031, 6, false), materials.spring));
  shock.add(new T.Mesh(new T.CylinderGeometry(.12, .12, .12, 16), materials.accent)).position.y = -radius * .45;
  const brakeLine = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([
    new T.Vector3(0, radius * .3, .03), new T.Vector3(.12, radius * .45, .14), new T.Vector3(.14, radius * .58, .11),
  ]), 18, .015, 5, false), materials.tread); steeringPivot.add(brakeLine);
  return { suspensionPivot, steeringPivot, spinPivot: wheelCenter, rotor, brakeGlow, caliper, upperArm, lowerArm, shock,
    radius, compression: 0 };
}

export function disposeWheelMaterials(materials: WheelMaterials): void {
  materials.tire.map?.dispose();
  for (const material of Object.values(materials)) material.dispose();
}
