const path = require('path')

const { execFile } = require('child_process')

const ffmpegPath = path.join(__dirname, '../ffmpeg/ffmpeg.exe')

function extractAudio(inputPath, outputPath, options = {}) {
	return new Promise((resolve, reject) => {
		const args = ['-y']

		if (Number.isFinite(options.startMs)) {
			args.push('-ss', (Math.max(0, options.startMs) / 1000).toFixed(3))
		}

		args.push('-i', inputPath)

		if (Number.isFinite(options.endMs) && Number.isFinite(options.startMs)) {
			const durationMs = Math.max(10, options.endMs - options.startMs)
			args.push('-t', (durationMs / 1000).toFixed(3))
		}

		args.push(
			'-vn',
			'-acodec',
			'pcm_s16le',
			'-ar',
			'16000',
			'-ac',
			'1',
			outputPath,
		)

		execFile(ffmpegPath, args, (error, stdout, stderr) => {
			if (error) {
				console.error(stderr)

				error.stderr = stderr
				reject(error)

				return
			}

			resolve(outputPath)
		})
	})
}

module.exports = {
	extractAudio,
}
