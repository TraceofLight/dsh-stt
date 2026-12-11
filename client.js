/** Browser half: own microphone button with live waveform; inserts into the draft or the focused question answer field. Also registers the plugin's settings form on the Plugins page. */
window.__ModuleLoader__.load({
  id: '@local/dsh-stt',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const SIDE = 'http://127.0.0.1:18230'
    const NS = 'dsh-stt'

    const PKG = '@local/dsh-stt'
    const ROW_ID = 'dsh-stt'

    const STRINGS = {
      ko: {
        button: '음성 입력', stop: '정지', transcribing: '전사 중…', recording: '녹음 중',
        empty: '인식된 텍스트가 없습니다', down: 'STT 프록시에 연결할 수 없습니다',
        failed: '전사 실패', conflict: '삽입할 위치를 찾을 수 없습니다',
        notConfigured: 'STT API 주소가 설정되지 않았습니다. Plugins → dsh-stt 설정에서 지정하세요',
        summary: '음성 인식에 사용할 STT API 주소와 키를 설정합니다.',
        loading: '설정을 불러오는 중…', unavailable: '이 설정은 지금 사용할 수 없습니다.',
        intro: '녹음한 오디오는 아래 STT API로 전송됩니다. 로컬 서버를 쓰려면 주소를 http://127.0.0.1:<포트>/v1 처럼 지정하세요.',
        baseURL: 'STT API 주소', baseURLHint: 'OpenAI/Whisper 호환 /v1 주소. 비워 두면 음성 입력이 동작하지 않습니다.',
        model: '모델', modelHint: '전사 요청에 항상 이 모델 이름을 사용합니다.',
        apiKeyEnv: '키 참조 이름', apiKeyEnvHint: '인증 키를 가리키는 이름(환경변수 형식). 비우면 Authorization 헤더 없이 요청합니다.',
        apiKey: 'API 키 값', apiKeyHint: '저장된 값은 표시되지 않습니다. 새 값을 입력하고 저장하면 DSH 자격 증명 저장소에 기록됩니다.',
        keySet: '설정됨', keyUnset: '설정 안 됨', keyReadOnly: '여기서 수정할 수 없음 (환경변수 등으로 설정)',
        keyNoRef: '키 참조 이름을 먼저 저장하세요.',
        stopKey: '녹음 정지 키', stopKeyHint: 'Enter, Space, Escape 등 KeyboardEvent.key 이름.',
        invalidBaseURL: 'http:// 또는 https:// 로 시작하는 주소를 입력하세요.',
        invalidRef: '영문자·숫자·밑줄만 쓸 수 있고 숫자로 시작할 수 없습니다.',
        invalidKey: '키에는 공백 없는 출력 가능한 ASCII 문자만 쓸 수 있습니다.',
        required: '필수 입력입니다.',
        save: '저장', saving: '저장 중…', discard: '변경 취소', saved: '저장했습니다.',
        saveFailed: '저장하지 못했습니다. 최신 값을 불러왔으니 다시 저장하세요.', keyFailed: 'API 키를 저장하지 못했습니다.',
        readOnly: '설정 파일이 읽기 전용이라 수정할 수 없습니다.',
      },
      en: {
        button: 'Voice input', stop: 'Stop', transcribing: 'Transcribing…', recording: 'Recording',
        empty: 'No speech recognized', down: 'Cannot reach the STT proxy',
        failed: 'Transcription failed', conflict: 'Cannot find an insertion point',
        notConfigured: 'The STT API address is not set. Set it in Plugins → dsh-stt settings',
        summary: 'Configure the STT API address and key used for speech recognition.',
        loading: 'Loading settings…', unavailable: 'These settings are not available right now.',
        intro: 'Recorded audio is sent to the STT API below. To use a local server, set the address to something like http://127.0.0.1:<port>/v1.',
        baseURL: 'STT API address', baseURLHint: 'OpenAI/Whisper-compatible /v1 address. Voice input does nothing while this is empty.',
        model: 'Model', modelHint: 'This model name is always sent with transcription requests.',
        apiKeyEnv: 'Key reference name', apiKeyEnvHint: 'Name of the credential (environment-variable style). Leave empty to send no Authorization header.',
        apiKey: 'API key value', apiKeyHint: 'The stored value is never shown. Enter a new value and save to write it to the DSH credential store.',
        keySet: 'Configured', keyUnset: 'Not configured', keyReadOnly: 'Cannot be changed here (set via environment variable, etc.)',
        keyNoRef: 'Save the key reference name first.',
        stopKey: 'Stop-recording key', stopKeyHint: 'A KeyboardEvent.key name such as Enter, Space, or Escape.',
        invalidBaseURL: 'Enter an address starting with http:// or https://.',
        invalidRef: 'Use letters, digits, and underscores only, not starting with a digit.',
        invalidKey: 'The key may contain only printable ASCII characters without spaces.',
        required: 'This field is required.',
        save: 'Save', saving: 'Saving…', discard: 'Discard changes', saved: 'Saved.',
        saveFailed: 'Could not save. The latest values are loaded; save again.', keyFailed: 'Could not save the API key.',
        readOnly: 'The settings file is read-only.',
      },
    }

    /** Validators return the locale key of the error to show, or an empty string. */
    const FIELD_ERRORS = {
      baseURL: text => (text === '' || /^https?:\/\/[^\s/]+/i.test(text) ? '' : 'invalidBaseURL'),
      model: text => (text.trim() === '' ? 'required' : ''),
      apiKeyEnv: text => (text === '' || /^[A-Za-z_][A-Za-z0-9_]*$/.test(text) ? '' : 'invalidRef'),
      stopKey: text => (text.trim() === '' ? 'required' : ''),
    }
    const KEY_PATTERN = /^[\x21-\x7E]+$/
    const NO_KEY = { configured: false, writable: false }

    function encodeWav(pcm) {
      const buf = new ArrayBuffer(44 + pcm.length * 2)
      const v = new DataView(buf)
      const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
      ws(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ')
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
      v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
      ws(36, 'data'); v.setUint32(40, pcm.length * 2, true)
      for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 32767, true)
      return new Uint8Array(buf)
    }

    async function toWav16k(blob) {
      const ctx = new AudioContext()
      try {
        const buf = await ctx.decodeAudioData(await blob.arrayBuffer())
        const data = buf.getChannelData(0)
        const len = Math.max(1, Math.floor(data.length * 16000 / buf.sampleRate))
        const ratio = buf.sampleRate / 16000
        const pcm = new Float32Array(len)
        for (let i = 0; i < len; i++) {
          const s = i * ratio
          const i0 = Math.floor(s)
          const i1 = Math.min(i0 + 1, data.length - 1)
          pcm[i] = data[i0] + (data[i1] - data[i0]) * (s - i0)
        }
        return encodeWav(pcm)
      } finally { await ctx.close() }
    }

    async function startRecording() {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      const chunks = []
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.start()
      const meterCtx = new AudioContext()
      const analyser = meterCtx.createAnalyser()
      analyser.fftSize = 256
      meterCtx.createMediaStreamSource(stream).connect(analyser)
      const samples = new Uint8Array(analyser.frequencyBinCount)
      return {
        analyser, samples, meterCtx,
        async stop() {
          const done = new Promise(resolve => { recorder.onstop = resolve })
          if (recorder.state === 'recording') recorder.stop()
          stream.getTracks().forEach(track => track.stop())
          await done
          await meterCtx.close().catch(() => {})
          return toWav16k(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }))
        },
      }
    }

    /** The question card's free-text answer field, identified by the CSS-module fieldInput suffix. */
    function findQuestionField() {
      const els = document.querySelectorAll('textarea[class*="fieldInput"]')
      return els.length ? els[els.length - 1] : null
    }

    /** POST a WAV to the host proxy and return the transcript text. */
    async function transcribeWav(wav) {
      const form = new FormData()
      form.append('file', new Blob([wav], { type: 'audio/wav' }), 'recording.wav')
      const res = await fetch(`${SIDE}/v1/audio/transcriptions`, { method: 'POST', body: form })
      if (!res.ok) throw new Error('failed')
      const json = await res.json()
      if (typeof json.text !== 'string' || json.text === '') throw new Error('empty')
      return json.text
    }

    /** Floating mic that appears only while a question card is mounted (data-question-key root). */
    function QuestionMic({ t }) {
      const tt = typeof t === 'function' ? t : (key) => key
      const [visible, setVisible] = React.useState(false)
      const [pos, setPos] = React.useState(null)
      const [phase, setPhase] = React.useState('idle')
      const [rec, setRec] = React.useState(null)
      const [dark, setDark] = React.useState(isDarkTheme)
      React.useEffect(() => {
        const check = () => setDark(isDarkTheme())
        const observer = new MutationObserver(check)
        observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
        return () => observer.disconnect()
      }, [])
      const capture = React.useRef(null)
      React.useEffect(() => {
        const check = () => {
          const card = document.querySelector('[data-question-key]')
          if (!card) { setVisible(false); setPos(null); return }
          const field = document.querySelector('textarea[class*="fieldInput"]')
          const footer = card.querySelector('footer')
          const actions = footer && footer.querySelector('[class*="footerActions"]')
          const r = (actions || footer || card).getBoundingClientRect()
          const fr = field ? field.getBoundingClientRect() : null
          setVisible(true)
          setPos({
            top: fr ? fr.top + fr.height / 2 - 16 : r.bottom - 48,
            right: Math.max(4, window.innerWidth - r.right),
          })
        }
        check()
        const observer = new MutationObserver(check)
        observer.observe(document.body, { childList: true, subtree: true })
        const poll = setInterval(check, 500)
        window.addEventListener('scroll', check, true)
        return () => { observer.disconnect(); clearInterval(poll); window.removeEventListener('scroll', check, true) }
      }, [])
      const finish = async () => {
        const active = capture.current
        if (!active) return
        capture.current = null
        setPhase('transcribing')
        try {
          const text = await transcribeWav(await active.stop())
          const field = findQuestionField()
          if (field) insertIntoField(field, text)
          setRec(null); setPhase('idle')
        } catch { setRec(null); setPhase('idle') }
      }
      const start = async () => {
        setPhase('recording')
        try { const r = await startRecording(); capture.current = r; setRec(r) }
        catch { setPhase('idle') }
      }
      if (!visible || !pos) return null
      const label = phase === 'recording' ? tt('stop') : phase === 'transcribing' ? tt('transcribing') : tt('button')
      return h('div', { style: { position: 'fixed', top: pos.top, right: pos.right, zIndex: 60, display: 'flex', alignItems: 'center', gap: 6 } },
        phase === 'recording' && rec ? h(Waveform, { recording: rec }) : null,
        phase === 'recording' ? h('span', { style: { fontSize: 12, color: '#e5484d', whiteSpace: 'nowrap' } }, tt('recording')) : null,
        h('button', {
          type: 'button', onClick: () => { if (phase === 'recording') void finish(); else void start() },
          disabled: phase === 'transcribing', 'aria-label': label, title: label,
          style: {
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: 32, height: 32, borderRadius: '50%',
            border: dark ? '1px solid rgba(255, 255, 255, 0.55)' : '1px solid rgba(0, 0, 0, 0.35)',
            background: 'transparent',
            color: dark ? '#ffffff' : 'rgba(0, 0, 0, 0.8)',
            cursor: 'pointer',
          },
        }, phase === 'recording'
          ? h('svg', { viewBox: '0 0 16 16', width: 18, height: 18, 'aria-hidden': true }, h('rect', { x: 4, y: 4, width: 8, height: 8, rx: 1.5, fill: 'currentColor' }))
          : phase === 'transcribing'
            ? h('svg', { viewBox: '0 0 16 16', width: 18, height: 18, 'aria-hidden': true, style: { animation: 'dsh-pulse 1s ease-in-out infinite' } },
                h('circle', { cx: 8, cy: 8, r: 5, fill: 'none', stroke: 'currentColor', strokeWidth: 2 }))
            : h('svg', { viewBox: '0 0 16 16', width: 20, height: 20, 'aria-hidden': true },
                h('rect', { x: 6, y: 1.5, width: 4, height: 8, rx: 2, fill: 'currentColor' }),
                h('path', { d: 'M4 7.5a4 4 0 0 0 8 0', stroke: 'currentColor', strokeWidth: 1.4, fill: 'none', strokeLinecap: 'round' }),
                h('path', { d: 'M8 11.5v2.5', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }))),
      )
    }

    /** Insert text at the cursor of a focused textarea/input; React controlled fields need the native setter plus an input event. */
    function insertIntoField(el, text) {
      if (!el || (el.tagName !== 'TEXTAREA' && el.tagName !== 'INPUT')) return false
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set
      const start = el.selectionStart ?? el.value.length
      const end = el.selectionEnd ?? el.value.length
      setter.call(el, el.value.slice(0, start) + text + el.value.slice(end))
      el.dispatchEvent(new Event('input', { bubbles: true }))
      const caret = start + text.length
      el.setSelectionRange(caret, caret)
      return true
    }

    /** Scrolling strip chart: newest amplitude column on the right, older columns shift left over time. */
    function Waveform({ recording }) {
      const ref = React.useRef(null)
      React.useEffect(() => {
        const canvas = ref.current
        const ctx2d = canvas.getContext('2d')
        const cols = 20
        const data = new Array(cols).fill(0)
        const samples = new Uint8Array(recording.analyser.frequencyBinCount)
        let raf = 0
        let last = 0
        const tick = (ts) => {
          raf = requestAnimationFrame(tick)
          if (ts - last < 60) return
          last = ts
          recording.analyser.getByteTimeDomainData(samples)
          let peak = 0
          for (let j = 0; j < samples.length; j++) peak = Math.max(peak, Math.abs(samples[j] - 128))
          data.push(Math.min(1, peak / 128 * 3.5))
          data.shift()
          const { width, height } = canvas
          ctx2d.clearRect(0, 0, width, height)
          ctx2d.fillStyle = '#e5484d'
          const bw = width / cols
          for (let i = 0; i < cols; i++) {
            const bh = Math.max(2, data[i] * height)
            ctx2d.fillRect(i * bw + bw * 0.15, (height - bh) / 2, bw * 0.7, bh)
          }
        }
        raf = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(raf)
      }, [recording])
      return h('canvas', { ref, width: 80, height: 24, 'aria-hidden': true, style: { display: 'block' } })
    }

    /** DSH marks the resolved dark theme on body; light uses the absence of the attribute. */
    const isDarkTheme = () => !!document.body && document.body.hasAttribute('data-ds-dark-theme')

    function VoiceInput({ inputActions, locked, onActiveChange, stopKey: seedStopKey, t }) {
      const [phase, setPhase] = React.useState('idle')
      const [message, setMessage] = React.useState('')
      const [rec, setRec] = React.useState(null)
      const [stopKey, setStopKey] = React.useState(seedStopKey || 'Enter')
      React.useEffect(() => {
        fetch(`${SIDE}/v1/config`).then(r => r.json())
          .then(j => { if (j && typeof j.stopKey === 'string' && j.stopKey) setStopKey(j.stopKey) })
          .catch(() => {})
      }, [])
      const [dark, setDark] = React.useState(isDarkTheme)
      React.useEffect(() => {
        const check = () => setDark(isDarkTheme())
        const observer = new MutationObserver(check)
        observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
        return () => observer.disconnect()
      }, [])
      const capture = React.useRef(null)
      const span = React.useRef(null)
      const field = React.useRef(null)
      const generation = React.useRef(0)
      const expanded = phase !== 'idle'
      React.useLayoutEffect(() => { onActiveChange(expanded); return () => { onActiveChange(false) } }, [expanded, onActiveChange])

      const cancel = () => {
        generation.current++
        capture.current = null
        setMessage(''); setPhase('idle')
      }
      React.useEffect(() => {
        if (phase !== 'recording') return
        const want = (stopKey === 'Space' ? ' ' : stopKey || 'Enter').toLowerCase()
        const handler = event => {
          const k = event.key.toLowerCase()
          if (k === 'escape') { event.preventDefault(); event.stopPropagation(); cancel(); return }
          if (k === want) { event.preventDefault(); event.stopPropagation(); void finish() }
        }
        document.addEventListener('keydown', handler, true)
        return () => document.removeEventListener('keydown', handler, true)
      }, [phase, stopKey])

      const finish = async () => {
        const active = capture.current
        if (!active) return
        const run = generation.current
        setPhase('transcribing')
        try {
          const wav = await active.stop()
          capture.current = null
          if (run !== generation.current) return
          const form = new FormData()
          form.append('file', new Blob([wav], { type: 'audio/wav' }), 'recording.wav')
          const res = await fetch(`${SIDE}/v1/audio/transcriptions`, { method: 'POST', body: form })
          if (run !== generation.current) return
          if (!res.ok) { setMessage(res.status === 503 ? t('notConfigured') : t('failed')); setPhase('idle'); return }
          const json = await res.json()
          if (typeof json.text !== 'string' || json.text === '') { setMessage(t('empty')); setPhase('idle'); return }
          const target = findQuestionField() || field.current
          field.current = null
          const placed = target ? insertIntoField(target, json.text) : inputActions.insertText(json.text, span.current)
          if (!placed) { setMessage(t('conflict')); setPhase('idle'); return }
          setPhase('idle')
        } catch {
          capture.current = null
          field.current = null
          if (run === generation.current) { setMessage(t('down')); setPhase('idle') }
        }
      }

      const start = async () => {
        if (locked || capture.current) return
        const run = ++generation.current
        setMessage('')
        setPhase('recording')
        span.current = inputActions.captureInsertion()
        try {
          const r = await startRecording()
          capture.current = r
          setRec(r)
        } catch {
          if (run === generation.current) { setMessage(t('down')); setPhase('idle') }
        }
      }

      const onClick = () => { if (phase === 'recording') void finish(); else void start() }
      const label = phase === 'recording' ? t('stop') : phase === 'transcribing' ? t('transcribing') : t('button')
      return h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
        h('button', {
          type: 'button', onClick,
          onMouseDown: () => { const a = document.activeElement; field.current = a && a.tagName === 'TEXTAREA' ? a : null },
          disabled: phase === 'transcribing' || locked,
          'aria-label': label, title: phase === 'recording' ? `${t('stop')} (${stopKey})` : label,
          style: {
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: 28, height: 28, borderRadius: '50%',
            border: dark ? '1px solid rgba(255, 255, 255, 0.55)' : '1px solid rgba(0, 0, 0, 0.35)',
            background: 'transparent',
            color: dark ? '#ffffff' : 'rgba(0, 0, 0, 0.8)',
            cursor: 'pointer',
          },
        }, phase === 'recording'
          ? h('svg', { viewBox: '0 0 16 16', width: 18, height: 18, 'aria-hidden': true }, h('rect', { x: 4, y: 4, width: 8, height: 8, rx: 1.5, fill: 'currentColor' }))
          : phase === 'transcribing'
            ? h('svg', { viewBox: '0 0 16 16', width: 18, height: 18, 'aria-hidden': true, style: { animation: 'dsh-pulse 1s ease-in-out infinite' } },
                h('circle', { cx: 8, cy: 8, r: 5, fill: 'none', stroke: 'currentColor', strokeWidth: 2 }))
            : h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': true },
                h('rect', { x: 6, y: 1.5, width: 4, height: 8, rx: 2, fill: 'currentColor' }),
                h('path', { d: 'M4 7.5a4 4 0 0 0 8 0', stroke: 'currentColor', strokeWidth: 1.4, fill: 'none', strokeLinecap: 'round' }),
                h('path', { d: 'M8 11.5v2.5', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }))),
        phase === 'recording' && rec ? h(Waveform, { recording: rec }) : null,
        phase === 'recording' ? h('span', { style: { fontSize: 12, color: '#e5484d', whiteSpace: 'nowrap', flexShrink: 0 } }, t('recording'))
          : phase === 'transcribing' ? h('span', { style: { fontSize: 12, opacity: 0.8, whiteSpace: 'nowrap', flexShrink: 0 } }, t('transcribing'))
          : message ? h('span', { style: { fontSize: 12, opacity: 0.8, whiteSpace: 'nowrap', flexShrink: 0 } }, message) : null,
      )
    }

    const INPUT_STYLE = {
      padding: '6px 8px', borderRadius: 6, border: '1px solid rgba(127, 127, 127, 0.45)',
      background: 'transparent', color: 'inherit', font: 'inherit', maxWidth: 440,
    }
    const HINT_STYLE = { fontSize: 12, opacity: 0.75 }
    const ERROR_STYLE = { fontSize: 12, color: '#e5484d' }
    const BUTTON_STYLE = {
      padding: '6px 14px', borderRadius: 6, border: '1px solid currentColor',
      background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer',
    }

    /** One labelled control with its hint, or its validation error in place of the hint. */
    function FieldRow({ id, label, hint, error, children }) {
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
        h('label', { htmlFor: id, style: { fontWeight: 600 } }, label),
        children,
        h('div', { style: error ? ERROR_STYLE : HINT_STYLE }, error || hint))
    }

    /** Configured/writable state of the credential a reference names; the value itself is never read. */
    function useKeyState(credentials, ref) {
      const [state, setState] = React.useState(NO_KEY)
      const refresh = React.useCallback(() => {
        if (ref === '') { setState(NO_KEY); return Promise.resolve() }
        return credentials.describe([ref]).then((res) => {
          const info = res && res.ok && res.value ? res.value[ref] : undefined
          setState(info ? { configured: !!info.configured, writable: info.writable !== false } : NO_KEY)
        }, () => {})
      }, [credentials, ref])
      React.useEffect(() => { void refresh() }, [refresh])
      return { state, refresh }
    }

    /** Store a typed key under the reference; true only when the Host accepted it. */
    async function storeKey(credentials, ref, value) {
      if (ref === '') return false
      try {
        const res = await credentials.set(ref, value)
        return !(res && res.ok === false)
      } catch { return false }
    }

    /** Draft form over the shared Host entry: edits are staged locally and written with the revision read before editing. */
    function SettingsForm({ t, store, credentials }) {
      const snap = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
      const [edits, setEdits] = React.useState({})
      const [keyDraft, setKeyDraft] = React.useState('')
      const [message, setMessage] = React.useState('')
      const [saving, setSaving] = React.useState(false)
      const revision = React.useRef(undefined)
      const savedRef = snap.value ? snap.value.apiKeyEnv : ''
      const key = useKeyState(credentials, savedRef)
      if (snap.status !== 'ready' || !snap.value) return h('p', { style: HINT_STYLE }, t(snap.status === 'unavailable' ? 'unavailable' : 'loading'))

      const valueOf = name => (name in edits ? edits[name] : snap.value[name])
      const errorOf = name => (name in edits ? FIELD_ERRORS[name](edits[name]) : '')
      const ops = Object.keys(edits).filter(name => edits[name] !== snap.value[name]).map(name => ({ op: 'set', path: [name], value: edits[name].trim() }))
      const keyError = keyDraft !== '' && !KEY_PATTERN.test(keyDraft) ? 'invalidKey' : ''
      const invalid = keyError !== '' || Object.keys(edits).some(name => errorOf(name) !== '')
      const canSave = snap.writable && !saving && !invalid && (ops.length > 0 || keyDraft !== '')

      const edit = (name, text) => {
        if (revision.current === undefined) revision.current = snap.revision
        setEdits({ ...edits, [name]: text })
        setMessage('')
      }
      const discard = () => { setEdits({}); setKeyDraft(''); setMessage(''); revision.current = undefined }
      const saveFields = async () => {
        if (ops.length === 0) return true
        if (await store.mutate(ops, revision.current)) { setEdits({}); revision.current = undefined; return true }
        revision.current = store.getSnapshot().revision
        return false
      }
      const saveKey = async () => {
        if (keyDraft === '') return true
        if (!(await storeKey(credentials, store.getSnapshot().value.apiKeyEnv, keyDraft))) return false
        setKeyDraft('')
        await key.refresh()
        return true
      }
      const save = async () => {
        setSaving(true)
        let result = 'saved'
        try {
          if (!(await saveFields())) result = 'saveFailed'
          else if (!(await saveKey())) result = 'keyFailed'
        } catch { result = 'saveFailed' }
        setSaving(false)
        setMessage(result)
      }

      const input = (name, label) => h(FieldRow, { id: `dsh-stt-${name}`, label: t(label), hint: t(`${label}Hint`), error: errorOf(name) && t(errorOf(name)) },
        h('input', {
          id: `dsh-stt-${name}`, type: 'text', value: valueOf(name), disabled: !snap.writable || saving,
          autoComplete: 'off', spellCheck: false, style: INPUT_STYLE, onChange: event => edit(name, event.target.value),
        }))
      const keyHint = !savedRef ? t('keyNoRef') : key.state.writable ? t('apiKeyHint') : t('keyReadOnly')
      const keyLabel = `${t('apiKey')} · ${key.state.configured ? t('keySet') : t('keyUnset')}`
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
        h('div', { style: HINT_STYLE }, t('intro')),
        input('baseURL', 'baseURL'),
        input('model', 'model'),
        input('apiKeyEnv', 'apiKeyEnv'),
        h(FieldRow, { id: 'dsh-stt-key', label: keyLabel, hint: keyHint, error: keyError && t(keyError) },
          h('input', {
            id: 'dsh-stt-key', type: 'password', value: keyDraft, autoComplete: 'new-password', spellCheck: false, style: INPUT_STYLE,
            disabled: !snap.writable || saving || !savedRef || !key.state.writable, onChange: event => setKeyDraft(event.target.value),
          })),
        input('stopKey', 'stopKey'),
        snap.writable ? null : h('div', { style: ERROR_STYLE }, t('readOnly')),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
          h('button', { type: 'button', disabled: !canSave, onClick: () => { void save() }, style: { ...BUTTON_STYLE, opacity: canSave ? 1 : 0.45 } }, saving ? t('saving') : t('save')),
          h('button', { type: 'button', disabled: saving, onClick: discard, style: { ...BUTTON_STYLE, border: '1px solid rgba(127, 127, 127, 0.45)' } }, t('discard')),
          message ? h('span', { role: 'status', style: message === 'saved' ? HINT_STYLE : ERROR_STYLE }, t(message)) : null))
    }

    function SettingsPage({ t, view, store, credentials }) {
      return view === 'summary' ? t('summary') : h(SettingsForm, { t, store, credentials })
    }

    /** Register the Plugins-page form for this bundle's row; needs the shared settings forms and the credentials remote. */
    function registerSettings(ctx) {
      const form = ctx.configForms.get(ROW_ID)
      const store = {
        subscribe: listener => form.subscribe(listener),
        getSnapshot: () => form.getSnapshot(),
        mutate: (ops, expectedRevision) => form.mutate(ops, expectedRevision),
      }
      const credentials = {
        describe: names => ctx.remote.credentials.describe(names),
        set: (ref, value) => ctx.remote.credentials.set(ref, value),
      }
      ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
        name: 'plugins.row.config', key: `${PKG}#${ROW_ID}`, locale: NS,
        inject: () => ({ store, credentials }),
      }, SettingsPage))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx, config) {
        const stopKey = (config && config.stopKey) || 'Enter'
        ctx.effect(() => {
          const style = document.createElement('style')
          style.textContent = '@keyframes dsh-pulse { 0%, 100% { opacity: 1 } 50% { opacity: 0.3 } }'
          document.head.appendChild(style)
          return () => style.remove()
        })
        ctx.effect(() => ctx.locale.register(NS, STRINGS))
        ctx.slots.inject('conversation.input.activity', () => ctx.slots.register({
          name: 'conversation.input.activity', id: 'dsh-stt', locale: NS,
          inject: () => ({ stopKey }),
        }, VoiceInput))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'dsh-stt-question', locale: NS,
        }, QuestionMic))
        // Optional: the mic keeps working in a profile without the settings services.
        ctx.inject(['configForms', 'remote', 'remote.credentials'], registerSettings)
      },
    }
  },
})