import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { LightProbeGenerator } from 'three/addons/lights/LightProbeGenerator.js';
import GUI from 'lil-gui';

const $ = id => document.getElementById(id);

