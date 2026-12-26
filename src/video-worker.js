import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { maxVideoMinutes, videoFolder, videoOriginal, videoPart, videoPoster } from './videos.js'

// Turns each uploaded video into the versions that are played: up to three sizes, each cut into short parts so a player can
// start quickly, skip around, and drop to a smaller size on a slow connection. Several workers can run at once.

const sizes = [
  { name: '1080', side: 1080, rate: 5000 },
  { name: '720', side: 720, rate: 2800 },
  { name: '360', side: 360, rate: 800 },
]
const partSeconds = 6
const maxAttempts = 3
const pause = ms => new Promise(done => setTimeout(done, ms))
// A problem with the file itself. Trying again would not help.
class BadVideo extends Error {}

function run(command, args, { signal, onLine } = {}) {
  return new Promise((resolve, reject) => {
    // The program reads files from strangers, so it is given none of this server's settings or keys.
    const child = spawn(command, args, { env: { PATH: process.env.PATH }, signal, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    let errors = ''
    child.stdout.on('data', chunk => {
      if (!onLine) { output += chunk; return }
      const lines = (output + chunk).split('\n')
      output = lines.pop()
      lines.forEach(onLine)
    })
    child.stderr.on('data', chunk => { errors = (errors + chunk).slice(-2000) })
    child.once('error', reject)
    child.once('close', code => code === 0 ? resolve(output) : reject(Object.assign(new Error(`${command} stopped with ${code}`), { stopped: true, detail: errors })))
  })
}

// Only the plain MP4/MOV and WebM readers, and only the address given: a file cannot point the program at anything else.
const inputOptions = ({ input, protocols, options = [] }, format) => ['-protocol_whitelist', protocols, ...options, '-f', format, '-i', input]

async function inspect(source, format, signal) {
  let found
  try {
    found = JSON.parse(await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,disposition:stream_side_data=rotation:format=duration',
      '-of', 'json', ...inputOptions(source, format)], { signal }))
  } catch (error) {
    if (error.stopped && !/Connection|HTTP error|timed out|I\/O error|Input\/output/i.test(error.detail)) throw new BadVideo('The file could not be read as a video.')
    throw error
  }
  const picture = found.streams?.find(stream => stream.codec_type === 'video' && stream.width && !stream.disposition?.attached_pic)
  if (!picture) throw new BadVideo('The file has no picture.')
  const seconds = Number(found.format?.duration) || 0
  if (seconds > maxVideoMinutes * 60) throw new BadVideo(`Videos can be up to ${maxVideoMinutes / 60} hours long.`)
  const turned = Math.abs((picture.side_data_list ?? []).find(entry => entry.rotation)?.rotation ?? 0) % 180 === 90
  return { seconds, width: turned ? picture.height : picture.width, height: turned ? picture.width : picture.height }
}

const even = value => Math.max(2, Math.round(value / 2) * 2)
// Never larger than the original. A video smaller than the smallest size keeps its own.
export function renditionsFor(width, height) {
  const side = Math.min(width, height)
  const fitting = sizes.filter(size => size.side <= side)
  return (fitting.length ? fitting : [{ ...sizes.at(-1), side }]).map(size => ({ ...size, width: even(width * size.side / side), height: even(height * size.side / side) }))
}

export async function convert({ source, format, folder, send, signal, onProgress = () => {} }) {
  const { seconds, width, height } = await inspect(source, format, signal)
  const renditions = renditionsFor(width, height)
  const poster = join(folder, 'poster.jpg')
  const still = at => run('ffmpeg', ['-v', 'error', '-y', '-ss', String(at), ...inputOptions(source, format), '-frames:v', '1',
    '-vf', `scale=${renditions[0].width}:${renditions[0].height}`, '-q:v', '4', poster], { signal })
  await still(Math.min(seconds * 0.1, 10)).catch(() => {})
  const image = await readFile(poster).catch(() => null) ?? await still(0).then(() => readFile(poster)).catch(() => null)
  if (!image) throw new BadVideo('The file could not be read as a video.')
  await send('poster', 'image/jpeg', image)

  for (const { name } of renditions) await mkdir(join(folder, name))
  const split = `[0:V:0]split=${renditions.length}${renditions.map(({ name }) => `[in${name}]`).join('')};` +
    renditions.map(size => `[in${size.name}]scale=${size.width}:${size.height},format=yuv420p,setsar=1[out${size.name}]`).join(';')
  const args = ['-v', 'error', '-nostdin', '-y', '-progress', 'pipe:1', ...inputOptions(source, format), '-t', String(maxVideoMinutes * 60 + 1), '-filter_complex', split,
    ...renditions.flatMap(({ name, rate }) => ['-map', `[out${name}]`, '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-crf', '23',
      '-maxrate', `${rate}k`, '-bufsize', `${rate * 2}k`, '-fpsmax', '60', '-force_key_frames', `expr:gte(t,n_forced*${partSeconds})`, '-sc_threshold', '0',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000', '-map_metadata', '-1', '-f', 'hls', '-hls_time', String(partSeconds), '-hls_playlist_type', 'vod',
      '-hls_segment_filename', join(folder, name, '%05d.ts'), join(folder, name + '.m3u8')])]

  // Finished parts go to storage and off this disk while the rest is still being made, so a long video needs little room here.
  const weights = Object.fromEntries(renditions.map(({ name }) => [name, []]))
  async function sendFinished(everything) {
    for (const { name } of renditions) {
      const ready = (await readdir(join(folder, name))).sort()
      if (!everything) ready.pop()
      for (let index = 0; index < ready.length; index += 4) {
        await Promise.all(ready.slice(index, index + 4).map(async file => {
          const number = parseInt(file, 10)
          const body = await readFile(join(folder, name, file))
          await send([name, number], 'video/mp2t', body)
          weights[name][number] = body.length
          await rm(join(folder, name, file))
        }))
      }
    }
  }
  let running = true
  const work = run('ffmpeg', args, { signal, onLine: line => {
    const at = line.startsWith('out_time_us=') && Number(line.slice(12)) / 1e6
    if (at > 0 && seconds) onProgress(Math.min(99, Math.floor(at / seconds * 100)))
  } }).finally(() => { running = false })
  work.catch(() => {})
  while (running) {
    await sendFinished(false)
    await Promise.race([work.catch(() => {}), pause(1000)])
  }
  try { await work } catch (error) {
    if (error.stopped && /Invalid data|could not find codec|Error while decoding|not contain any stream/i.test(error.detail)) throw new BadVideo('The file could not be converted.')
    throw error
  }
  await sendFinished(true)

  const made = []
  for (const { name, width: across, height: down } of renditions) {
    const parts = [...(await readFile(join(folder, name + '.m3u8'), 'utf8')).matchAll(/#EXTINF:([\d.]+)/g)].map(match => Number(match[1]))
    if (!parts.length || parts.length !== weights[name].filter(Boolean).length) throw new Error('The converted parts do not add up')
    made.push({ name, width: across, height: down, parts, bandwidth: Math.ceil(Math.max(...parts.map((length, number) => weights[name][number] * 8 / Math.max(length, 1)))) })
  }
  const total = made[0].parts.reduce((sum, length) => sum + length, 0)
  if (total > maxVideoMinutes * 60) throw new BadVideo(`Videos can be up to ${maxVideoMinutes / 60} hours long.`)
  // Losing the connection to storage can look like the end of the file. Better to try again than to show half a video.
  if (total < seconds * 0.95 - 5) throw new Error('The conversion ended before the video did')
  return { renditions: made, durationMs: Math.max(1, Math.round(total * 1000)) }
}

export function createVideoWorker({ db, store, leaseSeconds = 120 }) {
  async function claim() {
    // A video whose worker went away without finishing is taken over once its lease has run out.
    const { rows: [video] } = await db.query(`UPDATE iveki.videos v SET state = 'processing', attempts = v.attempts + 1, progress = 0, updated_at = now(),
        leased_until = now() + make_interval(secs => $1)
      FROM iveki.media_recordings r WHERE r.id = v.recording_id AND v.recording_id = (
        SELECT recording_id FROM iveki.videos WHERE state = 'waiting' OR (state = 'processing' AND leased_until < now())
        ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING v.recording_id AS id, v.attempts, r.mime`, [leaseSeconds])
    return video ?? null
  }

  async function make(video, stop) {
    const lost = new AbortController()
    const signal = AbortSignal.any([lost.signal, stop])
    const mine = `recording_id = $1 AND state = 'processing' AND attempts = $2`
    let progress = 0
    // Says "still working on it", and stops at once if the video was deleted or another worker has it.
    const beat = setInterval(() => {
      db.query(`UPDATE iveki.videos SET progress = $3, leased_until = now() + make_interval(secs => $4), updated_at = now() WHERE ${mine} RETURNING 1`,
        [video.id, video.attempts, progress, leaseSeconds])
        .then(({ rows }) => { if (!rows.length) lost.abort() }, error => console.error('Video progress was not saved', error.code ?? error.name))
    }, Math.min(5000, leaseSeconds * 250))
    const folder = await mkdtemp(join(tmpdir(), 'iveki-video-'))
    try {
      if (video.attempts > maxAttempts) throw new BadVideo('The video could not be prepared.')
      const { renditions, durationMs } = await convert({
        source: store.source(videoOriginal(video.id)), format: video.mime === 'video/webm' ? 'matroska' : 'mov', folder, signal,
        send: (part, mime, body) => { signal.throwIfAborted(); return store.put(part === 'poster' ? videoPoster(video.id) : videoPart(video.id, ...part), mime, body) },
        onProgress: value => { progress = value },
      })
      await db.query(`WITH done AS (UPDATE iveki.videos SET state = 'ready', progress = 100, renditions = $3, leased_until = NULL, failure = NULL, updated_at = now()
          WHERE ${mine} RETURNING recording_id)
        UPDATE iveki.media_recordings SET audio_duration_ms = $4 WHERE id IN (SELECT recording_id FROM done)`,
      [video.id, video.attempts, JSON.stringify(renditions), durationMs])
    } catch (error) {
      if (lost.signal.aborted) return
      const [state, attempts, failure] = stop.aborted ? ['waiting', video.attempts - 1, null]
        : error instanceof BadVideo || video.attempts >= maxAttempts ? ['failed', video.attempts, error instanceof BadVideo ? error.message : 'The video could not be prepared.']
          : ['waiting', video.attempts, null]
      if (!stop.aborted) console.error('Video conversion failed', video.id, error.message, error.detail ?? '')
      await db.query(`UPDATE iveki.videos SET state = $3, attempts = $4, failure = $5, progress = 0, leased_until = NULL, updated_at = now() WHERE ${mine}`,
        [video.id, video.attempts, state, attempts, failure])
    } finally {
      clearInterval(beat)
      await rm(folder, { recursive: true, force: true })
    }
  }

  async function removeDeleted() {
    // An hour's wait lets any address or conversion that is still in use run out first.
    const { rows } = await db.query("SELECT recording_id AS id, upload_id FROM iveki.video_removals WHERE created_at < now() - interval '1 hour' ORDER BY created_at LIMIT 20")
    for (const { id, upload_id: uploadId } of rows) {
      try {
        if (uploadId) await store.abortUpload(videoOriginal(id), uploadId)
        await store.removeAll(videoFolder(id))
        await db.query('DELETE FROM iveki.video_removals WHERE recording_id = $1', [id])
      } catch (error) { console.error('Video files were not removed', id, error.message) }
    }
  }

  // Does everything that is waiting, one video at a time, and says whether there was anything to do.
  async function drain(stop = new AbortController().signal) {
    let worked = false
    for (let video; !stop.aborted && (video = await claim()); worked = true) await make(video, stop)
    if (!stop.aborted) await removeDeleted()
    return worked
  }
  return { drain }
}

// Keeps working through the queue. `poke` checks it now instead of at the next look. With `idleMs`, the loop ends after that long with nothing to do.
export function runVideoWorker({ db, store, idleMs = null, everyMs = 15000 }) {
  const worker = createVideoWorker({ db, store })
  const stop = new AbortController()
  let poked = () => {}
  let again = false
  const done = (async () => {
    let last = Date.now()
    while (!stop.signal.aborted) {
      again = false
      try { if (await worker.drain(stop.signal)) last = Date.now() } catch (error) { console.error('Video queue check failed', error.code ?? error.message) }
      if (again) { last = Date.now(); continue }
      if (idleMs !== null && Date.now() - last > idleMs) return
      await new Promise(resolve => {
        const timer = setTimeout(resolve, everyMs)
        timer.unref?.()
        if (idleMs !== null) timer.ref?.()
        poked = () => { clearTimeout(timer); resolve() }
      })
    }
  })()
  return { done, poke() { again = true; poked() }, stop() { stop.abort(); poked(); return done } }
}
