import * as THREE from 'three';
import { IModelLoader } from './IModelLoader';

// ============================================================
//  Opcode constants (matching C++ VTK codes)
// ============================================================
const OP_TERMINATION = 0x00;
const OP_COMMENT = 0x3b; // ';'
const OP_OPEN_FIELD = 0x28; // '('
const OP_CLOSE_FIELD = 0x29; // ')'
const OP_INCLUDE_FIELD = 0x3c; // '<'
const OP_INCLUDE_FIELD_FROM = 0x26; // '&'
const OP_INCLUDE_SHELL = 0x5e; // '^'
const OP_CAMERA = 0x3e; // '>'
const OP_DIFFUSE = 0x22; // '"'
const OP_AMBIENT = 0x6d; // 'm'
const OP_SPECULAR = 0x70; // 'p'
const OP_EMISSION = 0x65; // 'e'
const OP_GCOLOR = 0x67; // 'g'
const OP_MATERIAL_SPHERE = 0x45; // 'E'
const OP_MODELLING_MATRIX = 0x25; // '%'
const OP_CIRCLE = 0x43; // 'C'
const OP_IMAGE = 0x69; // 'i'
const OP_LINE = 0x6c; // 'l'
const OP_LIGHT = 0x2e; // '.'
const OP_LIGHT_PROBE = 0x2c; // ','
const OP_MESH = 0x4d; // 'M' - legacy mesh
const OP_TRIMESH = 0x49; // 'I' - triangle mesh
const OP_SHELL = 0x53; // 'S' - shell mesh
const OP_ZRECT = 0x3f; // '?'
const OP_ANNOTATION = 0x41; // 'A'
const OP_REMARK = 0x72; // 'r'
const OP_TEXT = 0x54; // 'T'
const OP_TEXT3D = 0x64; // 'd'
const OP_ATTRIBUTE = 0x61; // 'a'
const OP_SETTINGS = 0x6f; // 'o'
const OP_OPTION = 0x50; // 'P'
const OP_OBJECT_STATUS = 0x4f; // 'O'
const OP_START_COMPRESSION = 0x5a; // 'Z'
const OP_STOP_COMPRESSION = 0x7a; // 'z'
const OP_VIEWPORT = 0x76; // 'v'
const OP_PROJECTOR = 0x6a; // 'j'
const OP_LINESTRIP = 0x63; // 'c'
const OP_START_USER_DATA = 0x5b; // '['
const OP_STOP_USER_DATA = 0x5d; // ']'
const OP_STENCIL = 0x6e; // 'n'
const OP_TEXTURE = 0x74; // 't'

const MAX_VIS_COUNT = 100_000_000;
const HIDDEN_VIS_NODE_NAMES = new Set([
  'navigation',
  'NaviBox',
  'sys_coordsystem',
]);

// ============================================================
//  In-memory data structures
// ============================================================
interface VisMaterial {
  diffuse: [number, number, number, number];
  ambient: [number, number, number, number];
  specular: [number, number, number, number];
  emission: [number, number, number, number];
  textures: string[]; // slot 0-5 texture names
}

function makeDefaultMaterial(): VisMaterial {
  return {
    diffuse: [0.8, 0.8, 0.8, 1.0],
    ambient: [0.2, 0.2, 0.2, 1.0],
    specular: [0.0, 0.0, 0.0, 100.0],
    emission: [0.0, 0.0, 0.0, 1.0],
    textures: [],
  };
}

interface VisMesh {
  cubeSize: number;
  texPathCount: number;
  positions: Float32Array;
  normals: Float32Array;
  texCoords: Float32Array;
  colors: Float32Array;
  colorComponents: number; // 0, 3, or 4
  indices: Uint32Array;
}

interface VisNode {
  name: string;
  rotation: Float32Array; // 9 floats, 3x3 row-major
  translation: Float32Array; // 3 floats
  material: VisMaterial;
  meshes: VisMesh[];
  includeShellPaths: string[];
  children: VisNode[];
}

interface VisTexture {
  name: string;
  filename: string;
  width: number;
  height: number;
  components: number; // 1, 3, or 4
  type: number; // 0=raw bytes, 1=float, 2=cubemap, 3=other
  pixels: Uint8Array;
}

// ============================================================
//  BinaryReader – wraps DataView with position cursor
// ============================================================
class BinaryReader {
  private dv: DataView;
  private pos: number;
  private version: number;
  private _gbkDecoder: TextDecoder | null = null;
  errorContext = ''; // auto-appended to all error messages

  constructor(buffer: ArrayBuffer, version = 620) {
    this.dv = new DataView(buffer);
    this.pos = 0;
    this.version = version;
    try {
      this._gbkDecoder = new TextDecoder('gbk');
    } catch {
      // gbk not supported in this browser, fallback to utf-8
    }
  }

  fail(msg: string): never {
    throw new Error(this.errorContext ? `${msg} (${this.errorContext})` : msg);
  }

  private guard(need: number): void {
    if (need < 0 || need > 128 * 1024 * 1024) {
      this.fail(`VIS 数据异常: 请求读取 ${need} 字节，超出合理范围`);
    }
    if (this.pos > this.dv.byteLength) {
      this.fail(`VIS 数据越界: 当前位置 ${this.pos} 已超出文件大小 ${this.dv.byteLength}`);
    }
    if (this.pos + need > this.dv.byteLength) {
      this.fail(`VIS 数据越界: 位置 ${this.pos} 需要 ${need} 字节，剩余 ${this.dv.byteLength - this.pos} 字节`);
    }
  }

  getVersion(): number {
    return this.version;
  }

  setVersion(v: number): void {
    this.version = v;
  }

  remaining(): number {
    return this.dv.byteLength - this.pos;
  }

  skip(n: number): void {
    if (n < 0) {
      this.fail(`VIS 数据异常: skip 负值 ${n}\n${this.dumpHex(32)}`);
    }
    if (n > 128 * 1024 * 1024) {
      this.fail(`VIS 数据异常: 跳过 ${n} 字节超出合理范围 (位置 ${this.pos}, 剩余 ${this.remaining()})\n${this.dumpHex(32)}`);
    }
    this.pos += n;
  }

  readUint8(): number {
    this.guard(1);
    const v = this.dv.getUint8(this.pos);
    this.pos += 1;
    return v;
  }

  readInt32(): number {
    this.guard(4);
    const v = this.dv.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }

  readUint32(): number {
    this.guard(4);
    const v = this.dv.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }

  readUint16(): number {
    this.guard(2);
    const v = this.dv.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }

  readFloat32(): number {
    this.guard(4);
    const v = this.dv.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }

  readFloat32Array(count: number): Float32Array {
    if (count === 0) return new Float32Array(0);
    this.guard(count * 4);
    const arr = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      arr[i] = this.dv.getFloat32(this.pos, true);
      this.pos += 4;
    }
    return arr;
  }

  /**
   * Read a GBK-encoded length-prefixed string.
   * lengthByte is the string length INCLUDING null terminator (matching C++ ReadOpenField).
   * The bytes are read, then truncated at the first null byte.
   */
  readString(lengthByte: number): string {
    let str = this.readRawString(lengthByte);
    str = str.replace(/[\/\\\r\n\t]/g, '_');
    return str || 'node';
  }

  /**
   * Read a GBK string: first read uint8 length, then bytes.
   */
  readStringAuto(): string {
    const len = this.readUint8();
    return this.readRawString(len);
  }

  /**
   * Read a GBK/UTF-8 fallback string without VIS node-name sanitizing.
   */
  readRawString(lengthByte: number): string {
    if (lengthByte === 0) {
      return '';
    }

    this.guard(lengthByte);
    const bytes = new Uint8Array(this.dv.buffer.slice(this.pos, this.pos + lengthByte));
    this.pos += lengthByte;

    let nullPos = bytes.length;
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) {
        nullPos = i;
        break;
      }
    }

    const content = bytes.subarray(0, nullPos);
    if (content.length === 0) {
      return '';
    }

    if (this._gbkDecoder) {
      return this._gbkDecoder.decode(content);
    }

    return new TextDecoder('utf-8').decode(content);
  }

  readColor4f(): [number, number, number, number] {
    const r = this.readFloat32();
    const g = this.readFloat32();
    const b = this.readFloat32();
    const a = this.readFloat32();
    return [r, g, b, a];
  }

  readInt32Array(count: number): Int32Array {
    if (count === 0) return new Int32Array(0);
    this.guard(count * 4);
    const arr = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      arr[i] = this.readInt32();
    }
    return arr;
  }

  readBytes(count: number): Uint8Array {
    this.guard(count);
    const bytes = new Uint8Array(this.dv.buffer.slice(this.pos, this.pos + count));
    this.pos += count;
    return bytes;
  }

  getPosition(): number {
    return this.pos;
  }

  setPosition(pos: number): void {
    if (pos < 0 || pos > this.dv.byteLength) {
      this.fail(`VIS 数据异常: 定位到非法位置 ${pos}`);
    }
    this.pos = pos;
  }

  /** Dump hex bytes around current position for debugging */
  dumpHex(radius: number): string {
    const start = Math.max(0, this.pos - radius);
    const end = Math.min(this.dv.byteLength, this.pos + radius);
    const count = end - start;
    const arr = new Uint8Array(this.dv.buffer, this.dv.byteOffset + start, count);
    const lines: string[] = [];
    for (let i = 0; i < count; i += 16) {
      const addr = (start + i).toString(16).padStart(8, '0');
      const slice = Array.from(arr.slice(i, i + 16));
      const hex = slice.map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
      const ascii = slice.map(b => (b >= 0x20 && b <= 0x7e) ? String.fromCharCode(b) : '.').join('');
      const marker = (start + i <= this.pos && this.pos < start + i + 16) ? ' <--' : '';
      lines.push(`  ${addr}: ${hex.padEnd(48)} ${ascii}${marker}`);
    }
    return `pos=0x${this.pos.toString(16)} (${this.pos}):\n` + lines.join('\n');
  }
}

// ============================================================
//  VIS Parser
// ============================================================
class VisParser {
  private reader: BinaryReader;
  private textures: VisTexture[] = [];
  private opHistory: Array<{ op: number; pos: number; char: string; node: string }> = [];

  constructor(buffer: ArrayBuffer) {
    this.reader = new BinaryReader(buffer);
  }

  parse(): VisNode {
    if (this.reader.remaining() === 0) {
      throw new Error('VIS 文件为空');
    }

    const root: VisNode = this.makeNode('root');

    try {
      while (this.reader.remaining() > 0) {
        const pos = this.reader.getPosition();
        const op = this.reader.readUint8();
        this.recordOpcode(op, pos, root.name);

        // CRITICAL: C++ ignores 0x00 in mid-file, only terminates at actual EOF
        if (op === OP_TERMINATION) {
          if (this.reader.remaining() > 0) {
            continue; // skip null bytes between records
          }
          break;
        }
        this.parseOpaqueOrRoot(op, root);
      }
    } catch (e: unknown) {
      const recent = this.opHistory.slice(-30).map(h => `  0x${h.op.toString(16).padStart(2, '0')}('${h.char}') @${h.pos} node="${h.node}"`).join('\n');
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`${msg}\n最近30个操作码:\n${recent}`);
    }

    this.resolveIncludes(root);
    return root;
  }

  getTextures(): VisTexture[] {
    return this.textures;
  }

  private makeNode(name: string): VisNode {
    return {
      name,
      rotation: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
      translation: new Float32Array([0, 0, 0]),
      material: makeDefaultMaterial(),
      meshes: [],
      includeShellPaths: [],
      children: [],
    };
  }

  private recordOpcode(op: number, pos: number, nodeName: string): void {
    this.opHistory.push({
      op,
      pos,
      char: op >= 32 && op < 127 ? String.fromCharCode(op) : '?',
      node: nodeName,
    });
    if (this.opHistory.length > 120) {
      this.opHistory.shift();
    }
  }

  private resolveIncludes(root: VisNode): void {
    this.resolveIncludesInNode(root, root);
  }

  private resolveIncludesInNode(root: VisNode, node: VisNode): void {
    for (const includePath of node.includeShellPaths) {
      const included = this.findNodeByPath(root, includePath);
      if (included && included !== node) {
        node.meshes.push(...included.meshes);
      }
    }

    for (const child of node.children) {
      this.resolveIncludesInNode(root, child);
    }
  }

  private findNodeByPath(root: VisNode, path: string): VisNode | null {
    const parts = path
      .split(/[\\/]+/)
      .map((part) => part.replace(/[\/\\\r\n\t]/g, '_'))
      .filter(Boolean);

    let index = 0;
    if (parts[index] === 'scene') {
      index++;
    }
    if (parts[index] === root.name) {
      index++;
    }

    return this.findNodeByPathParts(root, parts, index);
  }

  private findNodeByPathParts(node: VisNode, parts: string[], index: number): VisNode | null {
    if (index >= parts.length) {
      return node;
    }

    for (const child of node.children) {
      if (child.name === parts[index]) {
        return this.findNodeByPathParts(child, parts, index + 1);
      }
    }

    return null;
  }

  private parseOpaqueOrRoot(op: number, node: VisNode): void {
    const posBefore = this.reader.getPosition() - 1;
    this.reader.errorContext = `opcode=0x${op.toString(16).padStart(2, '0')}('${String.fromCharCode(op)}') pos=${posBefore} node="${node.name}"`;
    if (op === OP_OPEN_FIELD) {
      const child = this.parseOpenField();
      node.children.push(child);
    } else if (op === OP_MODELLING_MATRIX) {
      node.rotation = this.reader.readFloat32Array(9);
      node.translation = this.reader.readFloat32Array(3);
    } else if (op === OP_DIFFUSE || op === OP_GCOLOR) {
      node.material.diffuse = this.reader.readColor4f();
    } else if (op === OP_AMBIENT) {
      node.material.ambient = this.reader.readColor4f();
    } else if (op === OP_SPECULAR) {
      node.material.specular = this.reader.readColor4f();
    } else if (op === OP_EMISSION) {
      node.material.emission = this.reader.readColor4f();
    } else if (op === OP_TRIMESH) {
      try {
        const mesh = this.parseTriMesh();
        node.meshes.push(mesh);
      } catch (e) {
        throw new Error(`TriMesh 解析失败 (节点 "${node.name}", 偏移 ${this.reader.getPosition()}): ${e instanceof Error ? e.message : String(e)}`);
      }
    } else if (op === OP_MESH) {
      try {
        const mesh = this.parseMesh();
        node.meshes.push(mesh);
      } catch (e) {
        throw new Error(`Mesh 解析失败 (节点 "${node.name}", 偏移 ${this.reader.getPosition()}): ${e instanceof Error ? e.message : String(e)}`);
      }
    } else if (op === OP_SHELL) {
      try {
        const mesh = this.parseShell();
        node.meshes.push(mesh);
      } catch (e) {
        throw new Error(`Shell 解析失败 (节点 "${node.name}", 偏移 ${this.reader.getPosition()}): ${e instanceof Error ? e.message : String(e)}`);
      }
    } else if (op === OP_ATTRIBUTE) {
      this.parseAttribute(node);
    } else if (op === OP_TEXTURE) {
      try {
        this.parseTexture();
      } catch (e) {
        throw new Error(`Texture 解析失败 (偏移 ${this.reader.getPosition()}): ${e instanceof Error ? e.message : String(e)}`);
      }
    } else if (
      op === OP_INCLUDE_FIELD ||
      op === OP_INCLUDE_FIELD_FROM ||
      op === OP_INCLUDE_SHELL
    ) {
      this.parseInclude(op, node);
    } else if (op === OP_COMMENT) {
      this.parseComment();
    } else {
      // Skip unknown/irrelevant opcodes
      this.skipOpcode(op);
    }
  }

  private parseComment(): void {
    // Format: int32 len + string (e.g. "VIS 06.20")
    const len = this.reader.readInt32();
    const bytes = this.reader.readBytes(len);
    const str = new TextDecoder('utf-8').decode(bytes);
    const match = str.match(/VIS\s+V?(\d+)\.(\d+)/i);
    if (match) {
      const ver = parseInt(match[1], 10) * 100 + parseInt(match[2], 10);
      this.reader.setVersion(ver);
    }
  }

  private parseInclude(op: number, node: VisNode): void {
    let len: number;
    if (this.reader.getVersion() > 100 && (op === OP_INCLUDE_SHELL || op === OP_INCLUDE_FIELD_FROM)) {
      len = this.reader.readInt32();
    } else {
      len = this.reader.readUint8();
    }

    if (len <= 0) {
      return;
    }

    const bytes = this.reader.readBytes(len);
    if (op === OP_INCLUDE_SHELL) {
      const includePath = this.decodeIncludePath(bytes);
      if (includePath) {
        node.includeShellPaths.push(includePath);
      }
    }
  }

  private decodeIncludePath(bytes: Uint8Array): string {
    let nullPos = bytes.length;
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) {
        nullPos = i;
        break;
      }
    }
    const content = bytes.subarray(0, nullPos);
    try {
      return new TextDecoder('gbk').decode(content);
    } catch {
      return new TextDecoder('utf-8').decode(content);
    }
  }

  private parseOpenField(): VisNode {
    const len = this.reader.readUint8();
    const name = this.reader.readString(len);
    const node = this.makeNode(name);

    while (this.reader.remaining() > 0) {
      const pos = this.reader.getPosition();
      const op = this.reader.readUint8();
      this.recordOpcode(op, pos, node.name);
      if (op === OP_CLOSE_FIELD) {
        return node;
      }
      if (op === OP_TERMINATION) {
        if (this.reader.remaining() > 0) {
          continue;
        }
        throw new Error(`VIS 文件意外结束，节点 "${name}" 未闭合`);
      }
      this.parseOpaqueOrRoot(op, node);
    }
    throw new Error(`VIS 文件在节点 "${name}" 中意外结束`);
  }

  // ============================================================
  //  TriMesh (0x49) – Triangle mesh with LOD
  // ============================================================
  private parseTriMesh(): VisMesh {
    const lodCount = this.reader.readInt32();
    if (lodCount <= 0 || lodCount > 1000) {
      throw new Error(`Invalid VIS TriMesh LOD count: ${lodCount}`);
    }

    let bestMesh: VisMesh | null = null;
    let bestScore = 0;

    for (let lod = 0; lod < lodCount; lod++) {
      // Skip cubeSize (4 bytes) if cubeSize > 0
      const cubeSize = this.reader.readFloat32();

      const vertexCount = this.reader.readInt32();
      if (vertexCount < 0 || vertexCount > MAX_VIS_COUNT) {
        throw new Error(`Invalid VIS TriMesh vertex count: ${vertexCount}`);
      }
      const positions = this.reader.readFloat32Array(vertexCount * 3);

      // Normals
      let normals: Float32Array = new Float32Array(0);
      const hasNormal = this.reader.readUint8();
      if (hasNormal) {
        normals = this.reader.readFloat32Array(vertexCount * 3);
      }

      // TexCoords
      const texPathCount = this.reader.readInt32();
      if (texPathCount < 0 || texPathCount > 16) {
        throw new Error(`Invalid VIS TriMesh texture path count: ${texPathCount}`);
      }
      const hasTexCoord = this.reader.readUint8();
      let texCoords: Float32Array = new Float32Array(0);
      if (hasTexCoord && texPathCount > 0) {
        texCoords = this.reader.readFloat32Array(vertexCount * 2 * texPathCount);
      }

      // Colors
      const hasColor = this.reader.readUint8();
      let colors: Float32Array = new Float32Array(0);
      let colorComponents = 0;
      if (hasColor) {
        colorComponents = hasColor; // 1=RGB(3), 4=RGBA(4)
        const comp = colorComponents === 4 ? 4 : 3;
        colors = this.reader.readFloat32Array(vertexCount * comp);
      }

      // Faces (indices)
      const faceCount = this.reader.readInt32();
      if (faceCount < 0 || faceCount > MAX_VIS_COUNT) {
        throw new Error(`Invalid VIS TriMesh face count: ${faceCount}`);
      }
      const indexCount = faceCount * 3;
      let indices: Uint32Array;

      if (this.reader.getVersion() < 620) {
        // uint16 indices
        const tmp = new Uint16Array(indexCount);
        for (let i = 0; i < indexCount; i++) tmp[i] = this.reader.readUint16();
        indices = new Uint32Array(tmp);
      } else {
        // uint32 indices
        const tmp = new Uint32Array(indexCount);
        for (let i = 0; i < indexCount; i++) tmp[i] = this.reader.readUint32();
        indices = tmp;
      }

      // hasGeom
      const hasGeom = this.reader.readUint8();
      if (hasGeom) {
        const geomType = this.reader.readUint8(); // C++ ALWAYS reads geomType
        let geomSize = 0;
        if (geomType === 2) geomSize = 6;
        else if (geomType === 3) geomSize = 7;
        else if (geomType === 5) geomSize = this.reader.getVersion() <= 617 ? 4 : 7;
        else if (this.reader.getVersion() <= 617 && geomType === 6) geomSize = 7;
        if (hasGeom === 2) {
          geomSize = this.reader.readInt32(); // custom size from file
        }
        if (geomSize > 0) {
          this.reader.skip(geomSize * 4);
        }
      }

      // OBB
      const hasObb = this.reader.readUint8();
      if (hasObb) {
        this.reader.skip(60); // 15 floats
      }

      // Reserved / edges (C++: read edgeCount from file, skip 24*edgeCount, skip 1)
      const reserved = this.reader.readUint8();
      if (reserved) {
        const edgeCount = this.reader.readInt32();
        if (edgeCount > 0) {
          this.reader.skip(edgeCount * 24);
        }
        this.reader.skip(1);
      }

      // Choose best LOD
      const score = vertexCount + faceCount * 3;
      if (score > bestScore) {
        bestScore = score;
        bestMesh = {
          cubeSize,
          texPathCount,
          positions,
          normals,
          texCoords,
          colors,
          colorComponents,
          indices,
        };
      }
    }

    if (!bestMesh) {
      throw new Error('TriMesh 没有有效的 LOD 层级');
    }
    // C++ ReadTriMesh line 358: Skip(1) after all LODs
    this.reader.skip(1);
    return bestMesh;
  }

  // ============================================================
  //  Legacy Mesh (0x4D) – variable-length polygon mesh
  // ============================================================
  private parseMesh(): VisMesh {
    const pointCount = this.reader.readInt32();
    if (pointCount < 0 || pointCount > MAX_VIS_COUNT) {
      throw new Error(`Invalid VIS Mesh point count: ${pointCount}`);
    }
    const positions = this.reader.readFloat32Array(pointCount * 3);

    const normalCount = this.reader.readInt32();
    if (normalCount < 0 || normalCount > MAX_VIS_COUNT) {
      throw new Error(`Invalid VIS Mesh normal count: ${normalCount}`);
    }
    const normals =
      normalCount > 0 ? this.reader.readFloat32Array(normalCount * 3) : new Float32Array(0);

    const texCoordCount = this.reader.readInt32();
    if (texCoordCount < 0 || texCoordCount > MAX_VIS_COUNT) {
      throw new Error(`Invalid VIS Mesh texture coordinate count: ${texCoordCount}`);
    }
    const texCoords =
      texCoordCount > 0 ? this.reader.readFloat32Array(texCoordCount * 2) : new Float32Array(0);

    let pathCount = 1;
    if (this.reader.getVersion() >= 606) {
      pathCount = this.reader.readInt32();
      if (pathCount < 0 || pathCount > 16) {
        throw new Error(`Invalid VIS Mesh texture path count: ${pathCount}`);
      }
    }

    // Face list: variable-length polygon encoding
    const faceListLen = this.reader.readInt32();
    if (faceListLen < 0 || faceListLen > MAX_VIS_COUNT) {
      throw new Error(`Invalid VIS Mesh face list length: ${faceListLen}`);
    }
    const faceList = this.reader.readInt32Array(faceListLen);

    // Triangulate face list
    const indices = this.triangulateLegacyMesh(faceList, pathCount);

    // hasGeom
    const hasGeom = this.reader.readUint8();
    if (hasGeom) {
      const geomType = this.reader.readUint8(); // C++ always reads geomType
      let geomSize = 0;
      if (geomType === 2) geomSize = 6;          // skip 6*4=24 bytes
      else if (geomType === 3) geomSize = 7;     // skip 7*4=28 bytes
      if (geomSize > 0) {
        this.reader.skip(geomSize * 4);
      }
    }

    // OBB
    const hasObb = this.reader.readUint8();
    if (hasObb) this.reader.skip(60);

    // Fog
    const fogCount = this.reader.readInt32();
    if (fogCount < 0 || fogCount > MAX_VIS_COUNT) {
      throw new Error(`Invalid VIS Mesh fog count: ${fogCount}`);
    }
    if (fogCount > 0) {
      this.reader.skip(fogCount * 4 + 16); // floats + 4 params
    }

    // Reserved / LOD (C++: read lodCount, then faceListLengths + skip floats + skip face lists)
    const reserved = this.reader.readUint8();
    if (reserved) {
      const lodCount = this.reader.readInt32();
      if (lodCount < 0 || lodCount > 1000000) {
        throw new Error(`Mesh LOD count ${lodCount} 异常`);
      }
      if (lodCount > 0) {
        const lodFaceListLengths = this.reader.readInt32Array(lodCount);
        this.reader.skip(lodCount * 4); // skip float per LOD
        let totalLodFaceListLength = 0;
        for (let i = 0; i < lodCount; i++) {
          if (lodFaceListLengths[i] < 0 || lodFaceListLengths[i] > 100000000) {
            throw new Error(`Mesh LOD face list length ${lodFaceListLengths[i]} 异常`);
          }
          totalLodFaceListLength += lodFaceListLengths[i];
        }
        if (totalLodFaceListLength > 0) {
          this.reader.skip(totalLodFaceListLength * 4);
        }
      }
      this.reader.skip(1);
    }

    return {
      cubeSize: 0,
      texPathCount: pathCount,
      positions,
      normals: normalCount === pointCount ? normals : new Float32Array(0),
      texCoords: texCoordCount === pointCount ? texCoords : new Float32Array(0),
      colors: new Float32Array(0),
      colorComponents: 0,
      indices,
    };
  }

  /**
   * Triangulate legacy mesh face list.
   * Format: [count, v1_path, v1_point, ..., v2_path, v2_point, ...]
   * where stride = 1 + pathCount. Count is the vertex count for this polygon.
   * Triangulation: fan from vertex 0, resulting in [v0, v2, v1], [v0, v3, v2], ...
   */
  private triangulateLegacyMesh(faceList: Int32Array, pathCount: number): Uint32Array {
    const stride = 2 + pathCount;
    const triangles: number[] = [];
    let i = 0;

    while (i < faceList.length) {
      const count = faceList[i];
      if (count <= 0) break;
      i += 1;

      // Collect vertex references (only the point index matters for triangulation)
      const verts: number[] = [];
      for (let v = 0; v < count; v++) {
        const pointIdx = faceList[i + 1]; // C++: faceList[offset + 1]
        verts.push(pointIdx);
        i += stride;
      }

      // Fan triangulation: [first, third, second]
      for (let v = 1; v < count - 1; v++) {
        triangles.push(verts[0], verts[v + 1], verts[v]);
      }
    }

    return new Uint32Array(triangles);
  }

  // ============================================================
  //  Shell (0x53) – polygon mesh with hole markers (exact C++ ReadShell match)
  // ============================================================
  private parseShell(): VisMesh {
    const vertexCount = this.reader.readInt32();
    if (vertexCount < 0 || vertexCount > 100_000_000) {
      throw new Error(`Shell vertex count ${vertexCount} 异常`);
    }
    const positions = this.reader.readFloat32Array(vertexCount * 3);

    const faceListLen = this.reader.readInt32();
    if (faceListLen < 0 || faceListLen > 100_000_000) {
      throw new Error(`Shell face list length ${faceListLen} 异常`);
    }
    const faceList = this.reader.readInt32Array(faceListLen);
    const indices = this.triangulateShell(faceList);

    // Normals
    let normals = new Float32Array(0);
    const hasNormal = this.reader.readUint8();
    if (hasNormal === 1) {
      normals = this.reader.readFloat32Array(vertexCount * 3);
    } else if (hasNormal === 2) {
      let polyCount = 0;
      for (let i = 0; i < faceList.length;) {
        let vip = faceList[i];
        if (vip < 0) vip = -vip;
        if (vip <= 0 || i + 1 + vip > faceList.length) break;
        polyCount++;
        i += 1 + vip;
      }
      if (polyCount > 0) this.reader.skip(polyCount * 12);
    } else if (hasNormal >= 3) {
      this.reader.skip(Math.floor(vertexCount / 2) * 12);
    }

    // Geometry
    const hasGeom = this.reader.readUint8();
    if (hasGeom) {
      const geomType = this.reader.readUint8();
      let geomSize = 0;
      if (this.reader.getVersion() >= 600) {
        geomSize = this.reader.readInt32();
      } else if (geomType === 2) geomSize = 6;
      else if (geomType === 3) geomSize = 7;
      else if (geomType === 5) geomSize = 4;
      if (geomSize > 0) this.reader.skip(geomSize * 4);
    }

    // OBB
    const hasObb = this.reader.readUint8();
    if (hasObb) this.reader.skip(60);

    // Reserved cascade: texCoords → fog (C++ ReadShell lines 640-671, 3 levels max)
    let texCoords = new Float32Array(0);
    let reserved = this.reader.readUint8();
    if (reserved) {
      const texCount = this.reader.readInt32();
      if (texCount < 0 || texCount > 100_000_000) {
        throw new Error(`Shell tex coord count ${texCount} 异常`);
      }
      const shellTexCoords = this.reader.readFloat32Array(texCount * 2);
      if (texCount === vertexCount) {
        texCoords = shellTexCoords;
      }

      reserved = this.reader.readUint8();
      if (reserved) {
        const fogCount = this.reader.readInt32();
        if (fogCount < 0 || fogCount > 100_000_000) {
          throw new Error(`Shell fog count ${fogCount} 异常`);
        }
        if (fogCount > 0) {
          this.reader.skip(fogCount * 4 + 16);
          reserved = this.reader.readUint8(); // C++: read new reserved inside fog block
        }
      }
      // C++: flat checks (not nested) on last reserved value
      if (reserved && this.reader.getVersion() >= 604) {
        this.reader.skip(4); // sizeof(int)
      }
      if (reserved) {
        this.reader.skip(1);
      }
    }

    return {
      cubeSize: 0, texPathCount: 1, positions, normals,
      texCoords, colors: new Float32Array(0),
      colorComponents: 0, indices,
    };
  }

  private triangulateShell(faceList: Int32Array): Uint32Array {
    const triangles: number[] = [];
    let i = 0;

    while (i < faceList.length) {
      const count = faceList[i];
      if (count === 0) break;

      const absCount = Math.abs(count);
      i += 1;

      const verts: number[] = [];
      for (let v = 0; v < absCount; v++) {
        verts.push(faceList[i]);
        i += 1;
      }

      // Fan triangulation: [first, second, third]
      for (let v = 1; v < absCount - 1; v++) {
        triangles.push(verts[0], verts[v], verts[v + 1]);
      }
    }

    return new Uint32Array(triangles);
  }

  // ============================================================
  //  Texture (0x74)
  // ============================================================
  private parseTexture(): void {
    const name = this.reader.readStringAuto();
    const filename = this.reader.readStringAuto();

    const sizeX = this.reader.readInt32();
    const sizeY = this.reader.readInt32();
    const components = this.reader.readUint8();

    let type = 0;
    let compressedSize: number[] = [0, 0, 0, 0, 0, 0];
    if (this.reader.getVersion() >= 500) {
      type = this.reader.readUint8();
      if (this.reader.getVersion() >= 608) {
        if (this.reader.getVersion() >= 609) {
          compressedSize = [
            this.reader.readInt32(), this.reader.readInt32(),
            this.reader.readInt32(), this.reader.readInt32(),
            this.reader.readInt32(), this.reader.readInt32(),
          ];
        } else {
          compressedSize[0] = this.reader.readInt32();
        }
        this.reader.readUint32(); // visOption
        this.reader.readUint8();  // visPostHeaderByte
      } else {
        this.reader.skip(3); // C++: Skip(1); Skip(1); Skip(1);
      }
    }

    // Calculate pixel data size
    let byteCount = 0;
    if (compressedSize[0] > 0) {
      byteCount = compressedSize.reduce((a, b) => a + b, 0);
    } else {
      const formatSize = type === 1 || type === 2 ? 4 : 1;
      byteCount = sizeX * sizeY * components * formatSize;
      if (type === 2) byteCount *= 6;
    }

    // Only load if reasonable
    const MAX_PIXEL_BYTES = 512 * 1024 * 1024; // 512 MB
    const shouldLoad =
      byteCount > 0 &&
      byteCount <= MAX_PIXEL_BYTES &&
      compressedSize[0] === 0 &&
      (type === 0 || type === 3) &&
      sizeX > 0 &&
      sizeY > 0 &&
      components > 0 &&
      components <= 4;

    let pixels = new Uint8Array(0);
    if (shouldLoad) {
      pixels = this.reader.readBytes(byteCount);
    } else {
      this.reader.skip(byteCount);
    }

    // Trailing reserved byte
    this.reader.skip(1);

    this.textures.push({
      name, filename, width: sizeX, height: sizeY,
      components, type, pixels,
    });
  }

  // ============================================================
  //  Attribute (0x61) – material textures & renderer flags
  //  C++ ReadAttribute: always consumes data regardless of usage
  // ============================================================
  private parseAttribute(node: VisNode): void {
    const ver = this.reader.getVersion();
    if (ver < 602) {
      // Old format
      this.skipLengthStringByte();  // 1 + nameLen
      this.reader.readUint8();      // reflectable
      this.reader.skip(64);         // float*16
      this.reader.skip(28);         // float*7
      this.reader.skip(1);          // reserved
      return;
    }

    // Version >= 602: read 6 texture slot strings
    for (let s = 0; s < 6; s++) {
      const texName = this.reader.readStringAuto();
      if (texName && texName !== 'node') {
        node.material.textures[s] = texName;
      }
    }

    // Option flags bitmask (uint32)
    const optionFlags = this.reader.readUint32();
    const hasHdr = !!(optionFlags & (1 << 0));
    const hasRecordId = !!(optionFlags & (1 << 1));
    const reflectable = !!(optionFlags & (1 << 5)) || !!(optionFlags & (1 << 10));

    // Matrix data
    const matrixCount = this.reader.readInt32();
    if (matrixCount > 0) {
      this.reader.skip(matrixCount * 64); // float*16 per matrix
      if (ver >= 603) {
        this.reader.skip(matrixCount); // 1 byte per matrix
      }
    }

    // Reflection
    if (reflectable) {
      this.reader.skip(28); // float*7
    }
    this.reader.skip(1); // reserved byte

    // Record ID
    if (hasRecordId) {
      this.reader.skip(4);
    }

    // HDR data
    if (hasHdr) {
      if (ver < 607) {
        this.reader.skip(8); // 2 floats
      } else {
        this.reader.skip(12); // 3 floats
      }
    }

    // ALWAYS: one float (OUTSIDE hasHdr block, matching C++)
    this.reader.skip(4);

    // Reserved cascade — EXACT C++ pattern
    this.skipAttributeReserved();
  }

  private skipAttributeReserved(): void {
    if (this.reader.readUint8() === 0) return;
    this.reader.skip(4); // float

    if (this.reader.readUint8() === 0) return;
    this.reader.skip(4); // float

    if (this.reader.readUint8() === 0) return;
    this.reader.skip(4); // float

    if (this.reader.readUint8() === 0) return;
    this.reader.skip(60); // float*15

    if (this.reader.readUint8() === 0) return;
    this.reader.skip(1); // uint8

    if (this.reader.readUint8() === 0) return;
    this.skipLengthStringByte(); // variable string

    if (this.reader.readUint8() === 0) return;
    this.reader.skip(4); // int
    {
      const shapeParamSize = this.reader.readInt32();
      if (shapeParamSize > 0) {
        this.reader.skip(shapeParamSize * 4); // uint32 * shapeParamSize
      }
    }

    if (this.reader.readUint8() === 0) return;
    this.reader.skip(4); // int

    if (this.reader.readUint8() === 0) return;
    this.reader.skip(4); // int

    if (this.reader.readUint8() === 0) return;
    this.reader.skip(4); // float

    if (this.reader.readUint8() === 0) return;
    this.reader.skip(4); // int

    if (this.reader.readUint8() === 0) return;
    this.reader.skip(4); // float
    this.reader.skip(1); // final byte
  }

  // ============================================================
  //  Skip handlers — EXACT C++ byte consumption
  // ============================================================
  private skipOpcode(op: number): void {
    switch (op) {
      // Camera: 3*float*3 + float + 1 = 41 bytes (no string prefix!)
      case OP_CAMERA:
        this.reader.skip(12); // position float*3
        this.reader.skip(12); // target float*3
        this.reader.skip(12); // up float*3
        this.reader.skip(4);  // float
        this.reader.skip(1);  // reserved byte
        break;

      // Circle: float*3 + float*3 + float + 1 = 29 bytes
      case OP_CIRCLE:
        this.reader.skip(12 + 12 + 4 + 1);
        break;

      // Line: int count then 12*count floats
      case OP_LINE: {
        const count = this.reader.readInt32();
        if (count > 0) {
          this.reader.skip(12 * count);
        } else if (this.reader.remaining() >= 33) {
          // Some VIS 6.20 helper-axis lines store a 32-byte tail even when count is 0.
          const pos = this.reader.getPosition();
          this.reader.skip(32);
          const next = this.reader.readUint8();
          this.reader.setPosition(pos + 32);
          if (next === OP_OPEN_FIELD || next === OP_CLOSE_FIELD || next === OP_TERMINATION) {
            break;
          } else {
            this.reader.setPosition(pos);
          }
        }
        break;
      }

      // LineStrip: int count (+12*count) + int*2 + float + int = 20 + 12*count
      case OP_LINESTRIP: {
        const count = this.reader.readInt32();
        this.reader.errorContext = `${this.reader.errorContext} count=${count}`;
        if (count < 0 || count > 100_000_000) {
          this.reader.fail(`VIS LineStrip count=${count} 异常 (期望 0 ~ 100000000)`);
        }
        if (count > 0) this.reader.skip(12 * count);
        this.reader.skip(4 + 4 + 4 + 4);
        break;
      }

      // Image: skipLengthString + float*3 + float*3 + float*2 + 1 = 34 + stringLen
      case OP_IMAGE:
        this.skipLengthStringByte();
        this.reader.skip(12 + 12 + 8 + 1);
        break;

      // ZRect: float + float + float*3 + float + 1 = 25 bytes
      case OP_ZRECT:
        this.reader.skip(4 + 4 + 12 + 4 + 1);
        break;

      // ObjectStatus: version-dependent, default (>=620): 4 + 2 = 6 bytes
      case OP_OBJECT_STATUS:
        if (this.reader.getVersion() < 301) this.reader.skip(1);
        else this.reader.skip(4); // unsigned long (4 bytes on Windows)
        if (this.reader.getVersion() < 300) this.reader.skip(1);
        else this.reader.skip(2); // short (2 bytes)
        break;

      case OP_REMARK: {
        const len = this.reader.readInt32();
        if (len > 0) this.reader.skip(len);
        break;
      }
      case OP_TEXT:
        this.skipText2D();
        break;
      case OP_TEXT3D:
      case OP_ANNOTATION:
        this.skipLengthStringByte();
        break;

      // MaterialSphere: very complex, minimum ~93 bytes
      case OP_MATERIAL_SPHERE:
        this.reader.skip(4);  // int
        this.reader.skip(12 + 12 + 12 + 12); // 4 * float*3 = 48
        this.reader.skip(4 + 4 + 4 + 4 + 4 + 4); // 6 floats = 24
        // 4 strings with dynamic lengths
        for (let i = 0; i < 4; i++) {
          const len = this.reader.readInt32();
          this.reader.skip(Math.max(0, len));
        }
        // continuous flag
        if (this.reader.readUint8() !== 0) {
          const nameLen = this.reader.readInt32();
          this.reader.skip(Math.max(0, nameLen) + 1);
        }
        break;

      // Include: uint8 len + bytes for '<', int len + bytes for '^' and '&' (version > 100)
      case OP_INCLUDE_FIELD: {
        const len = this.reader.readUint8();
        this.reader.skip(len);
        break;
      }
      case OP_INCLUDE_FIELD_FROM:
      case OP_INCLUDE_SHELL: {
        let len: number;
        if (this.reader.getVersion() > 100) {
          len = this.reader.readInt32();
        } else {
          len = this.reader.readUint8();
        }
        this.reader.skip(Math.max(0, len));
        break;
      }

      // Settings: unsigned long + reserved cascade
      case OP_SETTINGS:
        this.reader.skip(4); // unsigned long
        this.skipSettingsReserved();
        break;

      // Option: int nameLen + bytes + intCount*4 + floatCount*4 + 1
      case OP_OPTION: {
        const nameLen = this.reader.readInt32();
        this.reader.skip(Math.max(0, nameLen));
        const intCount = this.reader.readInt32();
        if (intCount > 0) this.reader.skip(intCount * 4);
        const floatCount = this.reader.readInt32();
        if (floatCount > 0) this.reader.skip(floatCount * 4);
        this.reader.skip(1);
        break;
      }

      // Viewport: int nameLen + nameLen+1 + 16 + 4 + reserved * 2
      case OP_VIEWPORT: {
        const nameLen = this.reader.readInt32();
        this.reader.skip(Math.max(0, nameLen) + 1);
        this.reader.skip(16); // float*4
        this.reader.skip(4);  // int
        if (this.reader.readUint8() !== 0) {
          this.reader.skip(4); // int
          if (this.reader.readUint8() !== 0) {
            this.reader.skip(4); // float
            this.reader.skip(1);
          }
        }
        break;
      }

      // Light: very complex + name string
      case OP_LIGHT:
        this.skipLight();
        break;

      // LightProbe: very complex
      case OP_LIGHT_PROBE:
        this.skipLightProbe();
        break;

      // Projector: int len1 + len1+1 + int len2 + len2+1 + 36 + 8 + 4 + 4 + 1
      case OP_PROJECTOR: {
        let ilen = this.reader.readInt32();
        this.reader.skip(ilen + 1);
        ilen = this.reader.readInt32();
        this.reader.skip(ilen + 1);
        this.reader.skip(36 + 8 + 4 + 4 + 1);
        break;
      }

      // Stencil: int count + 12*count + 1
      case OP_STENCIL: {
        const count = this.reader.readInt32();
        if (count < 0 || count > 100_000_000) throw new Error('VIS Stencil count 异常');
        if (count > 0) this.reader.skip(12 * count);
        this.reader.skip(1);
        break;
      }

      // UserData: int length + length bytes
      case OP_START_USER_DATA: {
        const length = this.reader.readInt32();
        if (length > 0) this.reader.skip(length);
        break;
      }

      case OP_STOP_COMPRESSION:
      case OP_STOP_USER_DATA:
        break;

      case OP_START_COMPRESSION:
        throw new Error('VIS 压缩数据不受支持 (VTK_StartCompression)');

      default:
        throw new Error(
          `Unsupported VIS opcode 0x${op.toString(16).padStart(2, '0')} at byte ${this.reader.getPosition() - 1}\n${this.reader.dumpHex(32)}`
        );
    }
  }

  // ---- helper functions matching C++ patterns ----

  private skipLengthStringByte(): void {
    const len = this.reader.readUint8();
    this.reader.skip(len); // includes null terminator
  }

  private skipText2D(): void {
    this.reader.skip(31);
  }

  private skipSettingsReserved(): void {
    if (this.reader.readUint8() === 0) return;
    const len = this.reader.readInt32();
    this.reader.skip(Math.max(0, len) + 1);
    if (this.reader.readUint8() === 0) return;
    this.reader.skip(8); // int*2
    if (this.reader.readUint8() === 0) return;
    this.reader.skip(8); // float*2
    if (this.reader.readUint8() === 0) return;
    this.reader.skip(16); // float*4
    this.reader.skip(16); // float*4
    if (this.reader.readUint8() === 0) return;
    this.reader.skip(4); // float
    if (this.reader.readUint8() === 0) return;
    this.reader.skip(16); // float*4
    this.reader.skip(4);  // int
    this.reader.skip(1);
  }

  private skipLight(): void {
    // C++ SkipLight lines 833-891: 64 base + 9-level reserved chain
    this.reader.skip(4);  // int
    this.reader.skip(12); // float*3
    this.reader.skip(12); // float*3
    this.reader.skip(12); // float*3
    this.reader.skip(16); // float*4
    this.reader.skip(4);  // int
    this.reader.skip(4);  // int

    let reserved = this.reader.readUint8();
    if (reserved === 0) return;
    this.reader.skip(16); // float*4

    reserved = this.reader.readUint8();
    if (reserved === 0) return;
    this.reader.skip(16); // float*4

    reserved = this.reader.readUint8();
    if (reserved === 0) return;
    this.reader.skip(4);  // float

    reserved = this.reader.readUint8();
    if (reserved === 0) return;
    this.reader.skip(12); // float*3
    this.reader.skip(4);  // float

    reserved = this.reader.readUint8();
    if (reserved === 0) return;
    const count1 = this.reader.readInt32();
    if (count1 > 0) this.reader.skip(count1);

    reserved = this.reader.readUint8();
    if (reserved === 0) return;
    this.reader.skip(12); // float*3
    this.reader.skip(4);  // float

    reserved = this.reader.readUint8();
    if (reserved === 0) return;
    this.reader.skip(12); // float*3

    reserved = this.reader.readUint8();
    if (reserved === 0) return;
    this.reader.skip(1);

    reserved = this.reader.readUint8();
    if (reserved === 0) return;
    const count2 = this.reader.readInt32();
    if (count2 > 0) this.reader.skip(count2);
    this.reader.skip(1);
  }

  private skipLightProbe(): void {
    // C++ SkipLightProbe lines 893-928: 72 = sizeof(float)*6*3 = 4*6*3
    const optionLen = this.reader.readInt32();
    if (optionLen > 0) this.reader.skip(optionLen);
    this.reader.skip(4 + 4 + 12); // float + float + float*3 = 20
    const irrSize = this.reader.readInt32();
    if (irrSize > 0) this.reader.skip(72 * irrSize * irrSize); // 6*3*4*size^2
    const specSize = this.reader.readInt32();
    const specLevels = this.reader.readInt32();
    if (specSize > 0 && specLevels > 0)
      this.reader.skip(72 * specSize * specSize * specLevels);
    const brdfSize = this.reader.readInt32();
    if (brdfSize > 0) this.reader.skip(12 * brdfSize * brdfSize); // 3*4*size^2
    this.reader.skip(108); // float*27
    if (this.reader.readUint8() !== 0) {
      const envSize = this.reader.readInt32();
      if (envSize > 0) this.reader.skip(72 * envSize * envSize); // 6*3*4*size^2
      this.reader.skip(1);
    }
  }
}

// ============================================================
//  THREE.js conversion
// ============================================================
function getVisArrayBuffer(source: string | File): Promise<ArrayBuffer> {
  if (typeof source === 'string') {
    return fetch(source).then((r) => {
      if (!r.ok) throw new Error(`获取 VIS 文件失败: HTTP ${r.status}`);
      return r.arrayBuffer();
    });
  }
  return source.arrayBuffer();
}

function findChildByName(node: VisNode, name: string): VisNode | null {
  return node.children.find((child) => child.name === name) ?? null;
}

function findStandardVisModelNode(root: VisNode): VisNode {
  const sceneNode = findChildByName(root, 'scene');
  const modelNode = sceneNode ? findChildByName(sceneNode, 'model') : null;
  return modelNode ?? root;
}

function hasRenderableContent(node: VisNode): boolean {
  if (HIDDEN_VIS_NODE_NAMES.has(node.name)) {
    return false;
  }

  if (node.meshes.some((mesh) => mesh.positions.length >= 9 && mesh.indices.length >= 3)) {
    return true;
  }

  return node.children.some(hasRenderableContent);
}

function toFirstUvSet(mesh: VisMesh): Float32Array {
  const vertexCount = mesh.positions.length / 3;
  if (mesh.texCoords.length < vertexCount * 2) {
    return new Float32Array(0);
  }

  if (mesh.texPathCount <= 1 || mesh.texCoords.length === vertexCount * 2) {
    return mesh.texCoords.subarray(0, vertexCount * 2);
  }

  const uv = new Float32Array(vertexCount * 2);
  const stride = mesh.texPathCount * 2;
  for (let i = 0; i < vertexCount; i++) {
    uv[i * 2] = mesh.texCoords[i * stride];
    uv[i * 2 + 1] = mesh.texCoords[i * stride + 1];
  }
  return uv;
}

function toRgbaPixels(texture: VisTexture): Uint8Array | null {
  const pixelCount = texture.width * texture.height;
  if (pixelCount <= 0 || texture.pixels.length === 0) {
    return null;
  }

  if (texture.components === 4 && texture.pixels.length >= pixelCount * 4) {
    return texture.pixels;
  }

  if (texture.components === 3 && texture.pixels.length >= pixelCount * 3) {
    const rgba = new Uint8Array(pixelCount * 4);
    for (let pixel = 0; pixel < pixelCount; pixel++) {
      const src = pixel * 3;
      const dst = pixel * 4;
      rgba[dst] = texture.pixels[src];
      rgba[dst + 1] = texture.pixels[src + 1];
      rgba[dst + 2] = texture.pixels[src + 2];
      rgba[dst + 3] = 255;
    }
    return rgba;
  }

  if (texture.components === 1 && texture.pixels.length >= pixelCount) {
    const rgba = new Uint8Array(pixelCount * 4);
    for (let pixel = 0; pixel < pixelCount; pixel++) {
      const value = texture.pixels[pixel];
      const dst = pixel * 4;
      rgba[dst] = value;
      rgba[dst + 1] = value;
      rgba[dst + 2] = value;
      rgba[dst + 3] = 255;
    }
    return rgba;
  }

  return null;
}

function createTextureMap(textures: VisTexture[]): Map<string, THREE.DataTexture> {
  const map = new Map<string, THREE.DataTexture>();

  for (const texture of textures) {
    const rgba = toRgbaPixels(texture);
    if (!rgba || texture.width <= 0 || texture.height <= 0) {
      continue;
    }

    const dataTexture = new THREE.DataTexture(
      rgba,
      texture.width,
      texture.height,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    dataTexture.colorSpace = THREE.SRGBColorSpace;
    dataTexture.flipY = false;
    dataTexture.magFilter = THREE.LinearFilter;
    dataTexture.minFilter = THREE.LinearFilter;
    dataTexture.needsUpdate = true;

    if (texture.name) {
      map.set(texture.name, dataTexture);
    }
    if (texture.filename) {
      map.set(texture.filename, dataTexture);
    }
  }

  return map;
}

function getRenderableTexture(
  textureMap: Map<string, THREE.DataTexture>,
  textureName: string | undefined
): THREE.DataTexture | undefined {
  if (!textureName || textureName === ';' || textureName.startsWith('@#$')) {
    return undefined;
  }
  return textureMap.get(textureName);
}

function makeMaterial(
  node: VisNode,
  mesh: VisMesh,
  textureMap: Map<string, THREE.DataTexture>,
  hasUv: boolean
): THREE.MeshStandardMaterial {
  const mat = node.material;
  const diffuseTexture = hasUv ? getRenderableTexture(textureMap, mat.textures[0]) : undefined;
  const hasDiffuseTexture = diffuseTexture !== undefined;
  const emissiveMax = Math.max(mat.emission[0], mat.emission[1], mat.emission[2]);

  const materialParams: THREE.MeshStandardMaterialParameters = {
    color: hasDiffuseTexture ? new THREE.Color(1, 1, 1) : new THREE.Color(mat.diffuse[0], mat.diffuse[1], mat.diffuse[2]),
    roughness: hasDiffuseTexture ? 0.6 : 0.5,
    metalness: hasDiffuseTexture ? 0 : 0.1,
    side: THREE.DoubleSide,
    transparent: hasDiffuseTexture ? false : mat.diffuse[3] < 1.0,
    opacity: hasDiffuseTexture ? 1 : mat.diffuse[3],
    emissive: hasDiffuseTexture ? new THREE.Color(0, 0, 0) : new THREE.Color(mat.emission[0], mat.emission[1], mat.emission[2]),
    emissiveIntensity: hasDiffuseTexture ? 0 : (emissiveMax > 0 ? emissiveMax / 0.5 : 0),
    vertexColors: hasDiffuseTexture ? false : mesh.colors.length > 0,
  };

  if (diffuseTexture) {
    materialParams.map = diffuseTexture;
  }

  return new THREE.MeshStandardMaterial(materialParams);
}

function nodeToObject3D(node: VisNode, textureMap: Map<string, THREE.DataTexture>): THREE.Object3D {
  const group = new THREE.Group();
  group.name = node.name || 'VIS_Node';

  // Apply local transform
  const rot = node.rotation;
  const trans = node.translation;

  // Build 4x4 matrix from 3x3 rotation + 3x1 translation
  const matrix = new THREE.Matrix4();
  matrix.set(
    rot[0], rot[3], rot[6], trans[0],
    rot[1], rot[4], rot[7], trans[1],
    rot[2], rot[5], rot[8], trans[2],
    0, 0, 0, 1
  );
  matrix.decompose(group.position, group.quaternion, group.scale);

  // Meshes
  for (const mesh of node.meshes) {
    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));

    if (mesh.normals.length > 0) {
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
    }

    const uv = toFirstUvSet(mesh);
    if (uv.length > 0) {
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }

    if (mesh.colors.length > 0) {
      const comp = mesh.colorComponents === 4 ? 4 : 3;
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(mesh.colors, comp));
    }

    // GPU-friendly index buffer
    const maxIndex = mesh.positions.length / 3;
    if (maxIndex <= 65535) {
      geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(mesh.indices), 1));
    } else {
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.indices), 1));
    }

    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

    const threeMaterial = makeMaterial(node, mesh, textureMap, uv.length > 0);
    const threeMesh = new THREE.Mesh(geometry, threeMaterial);
    threeMesh.name = node.name + '_Mesh';
    threeMesh.castShadow = true;
    threeMesh.receiveShadow = true;

    group.add(threeMesh);
  }

  // Children
  for (const child of node.children) {
    if (hasRenderableContent(child)) {
      group.add(nodeToObject3D(child, textureMap));
    }
  }

  return group;
}

// ============================================================
//  VisModelLoader – implements IModelLoader
// ============================================================
export class VisModelLoader implements IModelLoader {
  async load(source: string | File): Promise<THREE.Object3D> {
    let buffer: ArrayBuffer;

    try {
      buffer = await getVisArrayBuffer(source);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '未知错误';
      throw new Error(`读取 VIS 文件失败: ${msg}`);
    }

    if (buffer.byteLength === 0) {
      throw new Error('VIS 文件内容为空');
    }

    let rootNode: VisNode;
    let textures: VisTexture[];
    try {
      const parser = new VisParser(buffer);
      rootNode = parser.parse();
      textures = parser.getTextures();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '未知错误';
      throw new Error(`VIS 解析失败: ${msg}`);
    }

    if (!rootNode) {
      throw new Error('VIS 解析返回空结果');
    }

    // Build THREE.Object3D hierarchy from the VisNode tree
    const rootGroup = new THREE.Group();
    rootGroup.name = 'VIS_Model';
    const modelRoot = findStandardVisModelNode(rootNode);
    const textureMap = createTextureMap(textures);

    if (hasRenderableContent(modelRoot)) {
      rootGroup.add(nodeToObject3D(modelRoot, textureMap));
    }

    if (rootGroup.children.length === 0) {
      throw new Error('VIS 文件已解析但未生成任何渲染节点');
    }

    return rootGroup;
  }

  getSupportedExtensions(): string[] {
    return ['vis', 'vsn'];
  }
}
