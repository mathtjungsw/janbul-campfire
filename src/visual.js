import {
  ACESFilmicToneMapping, AdditiveBlending, AmbientLight, BufferAttribute, BufferGeometry, Color,
  DirectionalLight, DoubleSide, FogExp2, HemisphereLight, Mesh, PerspectiveCamera, PlaneGeometry,
  PointLight, Points, PointsMaterial, Scene, ShaderMaterial, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const flames = [
  {width:.15,height:.21,light:3.6,sparks:5,wood:0},
  {width:.48,height:.67,light:17,sparks:13,wood:.41},
  {width:1.22,height:1.63,light:55,sparks:35,wood:.86},
  {width:1.61,height:2.21,light:85,sparks:49,wood:1.02},
  {width:1.99,height:2.85,light:123,sparks:63,wood:1.18},
];

function makeFlame(number) {
  return new ShaderMaterial({
    transparent:true,
    depthWrite:false,
    side:DoubleSide,
    blending:AdditiveBlending,
    uniforms:{time:{value:0},opacity:{value:.65},phase:{value:number * 1.85}},
    vertexShader:`
      varying vec2 positionInFlame;
      void main() {
        positionInFlame = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader:`
      varying vec2 positionInFlame;
      uniform float time;
      uniform float opacity;
      uniform float phase;
      float plume(vec2 p, float phase, float lean) {
        float y = p.y;
        float drift = .095 * sin(time*5.0 - y*10.0 + phase) * y + y*y*lean;
        float width = (.24 + sin(y*6.4 + time*3.1 + phase)*.053) * pow(max(.001,1.0-y), .64);
        float edges = abs(p.x-.5-drift) / width;
        return (1.0-smoothstep(.19,1.0,edges)) * smoothstep(0.0,.065,y) * (1.0-smoothstep(.80,1.0,y));
      }
      void main() {
        vec2 p = positionInFlame;
        float main = plume(p,phase,.14);
        float left = plume(vec2(p.x+.145,p.y*1.28),phase+2.5,-.21);
        float right = plume(vec2(p.x-.15,p.y*1.43),phase+4.1,.25);
        float density = max(main,max(left*.76,right*.7));
        vec3 outside = mix(vec3(.75,.045,.004),vec3(1.0,.26,.034),1.0-p.y);
        vec3 center = mix(vec3(1.0,.79,.36),vec3(1.0,.35,.043),p.y);
        vec3 color = mix(outside,center,smoothstep(.24,.95,density)*(1.0-p.y*.67));
        gl_FragColor = vec4(color,density*opacity*(.83+.17*sin(time*7.0+phase)));
      }
    `,
  });
}

export async function createVisual(root, media) {
  const renderer = new WebGLRenderer({alpha:false,antialias:true,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.55));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.13;
  const scene = new Scene();
  scene.background = new Color('#0b131c');
  scene.fog = new FogExp2('#101a20',.025);
  const [model,configuration] = await Promise.all([
    new GLTFLoader().loadAsync(media + 'forest.glb'),
    fetch(media + 'camera.json').then(response => {
      if (!response.ok) throw new Error('camera');
      return response.json();
    }),
  ]).catch(error => { renderer.dispose(); throw error; });
  scene.add(model.scene);
  const camera = new PerspectiveCamera(configuration.verticalFov,1,.05,80);
  camera.position.fromArray(configuration.eye);
  camera.lookAt(...configuration.target);
  const wood = model.scene.getObjectByName('Wood');
  const match = model.scene.getObjectByName('Match stick');
  const tip = model.scene.getObjectByName('Match head');
  scene.add(new HemisphereLight('#80b7ed','#35261d',1.15));
  scene.add(new AmbientLight('#7596bd',.14));
  const moon = new DirectionalLight('#4e8fc1',1.03);
  moon.position.set(-4,9,-3);
  scene.add(moon);
  const warm = new PointLight('#ff9b53',flames[0].light,18,2);
  scene.add(warm);

  const planes = Array.from({length:3},(_,index) => {
    const plane = new Mesh(new PlaneGeometry(1,1),makeFlame(index));
    plane.rotation.y = camera.rotation.y + index * Math.PI / 3;
    plane.renderOrder = 1;
    scene.add(plane);
    return plane;
  });
  const particles = Array.from({length:66},() => Math.random());
  const vertices = new Float32Array(particles.length * 3);
  const colors = new Float32Array(particles.length * 3);
  const particlesGeometry = new BufferGeometry();
  particlesGeometry.setAttribute('position',new BufferAttribute(vertices,3));
  particlesGeometry.setAttribute('color',new BufferAttribute(colors,3));
  const embers = new Points(particlesGeometry,new PointsMaterial({
    vertexColors:true,size:.037,transparent:true,opacity:.85,depthWrite:false,blending:AdditiveBlending,
  }));
  embers.frustumCulled = false;
  embers.renderOrder = 2;
  scene.add(embers);
  root.appendChild(renderer.domElement);

  let size = flames[0];
  let tier = 0;
  let isBurning = false;
  let hasFire = false;
  let visible = !document.hidden;
  let animation = 0;
  let drawn = 0;
  let flashUntil = 0;
  const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;

  function draw(milliseconds) {
    const t = milliseconds / 1000;
    const burst = Math.max(0,(flashUntil - milliseconds) / 650);
    const scale = (isBurning ? 1 : hasFire ? .40 : .30) * (1 + burst*.24);
    const x = tier === 0 ? .15 : .07;
    const firstY = tier === 0 ? .081 : .28;
    const power = (isBurning ? 1 : hasFire ? .30 : .19) * (1 + burst*.36);
    warm.position.set(x,firstY + size.height*.28*scale,-.05);
    warm.intensity = size.light * power * (motion ? 1 + .12*Math.sin(t*8.4) + .06*Math.sin(t*20.3) : 1);
    for (const plane of planes) {
      plane.position.set(x,firstY + size.height*scale*.5,-.055);
      plane.scale.set(size.width*scale,size.height*scale,1);
      plane.material.uniforms.opacity.value = (isBurning ? .61 : .48) * (1 + burst*.3);
      plane.material.uniforms.time.value = motion ? t : 0;
    }
    const count = motion ? Math.min(size.sparks,Math.floor(size.sparks*(isBurning ? 1 : .27))) : 0;
    for (let i = 0; i < count; i++) {
      const phase = particles[i];
      const age = (t*(.12 + phase*.17) + phase*43) % 1;
      const spread = size.width * (.08 + age*.15);
      vertices.set([
        x + Math.sin(phase*98 + t*.51)*spread + age*age*.27*size.width,
        firstY + age * size.height * (1.18 + phase*.9),
        -.05 + Math.cos(phase*91)*spread,
      ],i*3);
      const fading = Math.sin(Math.PI * age) * (1.1 - age*.45);
      colors.set([fading,.34*fading,.065*fading],i*3);
    }
    particlesGeometry.setDrawRange(0,count);
    particlesGeometry.attributes.position.needsUpdate = true;
    particlesGeometry.attributes.color.needsUpdate = true;
    renderer.render(scene,camera);
  }

  function resize() {
    const {clientWidth:width,clientHeight:height} = root;
    if (!width || !height) return;
    renderer.setSize(width,height,false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (visible) draw(performance.now());
  }

  function frame(now) {
    animation = 0;
    if (!visible) return;
    if (now - drawn >= 32) {
      draw(now);
      drawn = now;
    }
    animation = requestAnimationFrame(frame);
  }
  const observer = new ResizeObserver(resize);
  observer.observe(root);
  renderer.domElement.addEventListener('webglcontextlost',event => {
    event.preventDefault();
    root.classList.remove('active');
    cancelAnimationFrame(animation);
    animation = 0;
  });
  renderer.domElement.addEventListener('webglcontextrestored',() => {
    root.classList.add('active');
    if (visible && !animation) animation = requestAnimationFrame(frame);
  });
  resize();
  root.classList.add('active');

  return {
    setVisible(show) {
      visible = show;
      if (show && !animation) animation = requestAnimationFrame(frame);
      else if (!show && animation) {cancelAnimationFrame(animation);animation = 0;}
    },
    show(level,burning,started) {
      tier = level;
      size = flames[level];
      isBurning = burning;
      hasFire = started;
      if (wood) {wood.visible = level > 0;wood.scale.setScalar(size.wood || 1);}
      if (match) match.visible = level === 0;
      if (tip) tip.visible = level === 0;
      if (visible) draw(performance.now());
    },
    burst() { if (motion) flashUntil = performance.now() + 650; },
  };
}
