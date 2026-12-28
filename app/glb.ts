import {
  Box3,
  HemisphereLight,
  DirectionalLight,
  Scene,
  PerspectiveCamera,
  Vector3,
  WebGLRenderer,
  LoadingManager,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

// Изолированный просмотр. Импорт не изменяет схему и граф проходов.
export function initViewer() {
  const file = document.querySelector<HTMLInputElement>('#file')!
  const target = document.querySelector<HTMLElement>('#preview')!
  const dialog = target.closest('dialog')!
  let dispose = () => {}
  dialog.addEventListener('close', () => {
    dispose()
    target.replaceChildren()
    file.value = ''
  })
  file.onchange = async () => {
    const f = file.files?.[0]
    if (!f) return
    dispose()
    target.textContent = 'Загрузка…'
    try {
      const manager = new LoadingManager()
      manager.setURLModifier((url) => {
        if (!/^(blob:|data:)/.test(url)) throw Error('external')
        return url
      })
      const data = await f.arrayBuffer()
      if (new DataView(data).getUint32(0, true) !== 0x46546c67) throw Error('format')
      const model = (await new GLTFLoader(manager).parseAsync(data, '')).scene
      if (file.files?.[0] !== f) return
      const bounds = new Box3().setFromObject(model)
      const size = bounds.getSize(new Vector3()).length()
      if (!size) throw Error('empty')
      model.position.sub(bounds.getCenter(new Vector3()))
      const scene = new Scene(),
        camera = new PerspectiveCamera(42, 1, size / 1000, size * 100)
      const light = new DirectionalLight(0xffffff, 2)
      light.position.set(4, 7, 2)
      scene.add(model, light, new HemisphereLight(0xffffff, 0x8998bc, 2))
      const renderer = new WebGLRenderer({ antialias: true })
      renderer.setClearColor(0xeef3fa)
      target.replaceChildren(renderer.domElement)
      const width = target.clientWidth
      renderer.setSize(width, width * 0.69)
      camera.aspect = 1 / 0.69
      camera.updateProjectionMatrix()
      camera.position.set(size * 0.65, size, size * 1.1)
      const controls = new OrbitControls(camera, renderer.domElement)
      const render = () => renderer.render(scene, camera)
      controls.addEventListener('change', render)
      controls.update()
      render()
      dispose = () => {
        controls.dispose()
        renderer.dispose()
        renderer.forceContextLoss()
        dispose = () => {}
      }
    } catch {
      target.textContent =
        'Не удалось открыть модель. Нужны WebGL 2 и автономный GLB без внешних ресурсов и сжатия.'
    }
  }
}
