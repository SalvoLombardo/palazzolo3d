import { Mesh, Texture, type BufferGeometry, type Material, type Object3D } from 'three';

/**
 * Libera la memoria GPU di un sottoalbero: geometrie, materiali e le texture dei materiali.
 *
 * La memoria della GPU non è gestita dal garbage collector di JavaScript: togliere un oggetto
 * dalla scena non basta, va chiamato `dispose()` su ogni risorsa che il renderer ha caricato
 * sulla GPU. Vedi docs/glossary-3d.md#dispose.
 *
 * - Un `Set` evita di liberare due volte una risorsa condivisa tra più mesh.
 * - Le texture non si liberano con il materiale: un materiale ne può avere diverse (colore,
 *   normali, rugosità…) nelle sue proprietà, e vanno cercate una per una.
 * - Le immagini decodificate come `ImageBitmap` (PNG e JPEG nei glTF, su Chrome) occupano
 *   anche memoria della CPU fuori dal garbage collector: si chiudono esplicitamente.
 *
 * Non va usata su oggetti che condividono risorse con altri ancora in scena (es. le copie di
 * un modello in cache): quelle le libera l'`AssetManager` quando nessuno le usa più.
 */
export function disposeObjectTree(root: Object3D): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    geometries.add(object.geometry as BufferGeometry);
    const material = object.material as Material | Material[];
    for (const item of Array.isArray(material) ? material : [material]) materials.add(item);
  });

  const textures = new Set<Texture>();
  for (const material of materials) {
    for (const value of Object.values(material) as unknown[]) {
      if (value instanceof Texture) textures.add(value as Texture);
    }
  }

  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) {
    texture.dispose();
    const image: unknown = texture.source.data;
    if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close();
  }
}
