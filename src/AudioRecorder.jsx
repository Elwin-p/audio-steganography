import { useRef, useState } from 'react'

function AudioRecorder() {
    const [isRecording, setIsRecording] = useState(false);
    const [audioFile, setAudioFile] = useState(null);
    const [isPaused,setIsPaused] = useState(false); 
    const [inputType,setInputType] = useState("none"); 
    const [audioBuffer, setAudioBuffer] = useState(null);
    const [message, setMessage] = useState("");
    const [decodedMessage, setDecodedMessage] = useState("");

    const audioContextRef = useRef(null);
    const audioElementRef = useRef(null);
    const analyserRef = useRef(null);
    const canvasRef = useRef(null);
    const digitalCanvasRef = useRef(null);
    const freqCanvasRef = useRef(null);
    const isPausedRef = useRef(false)

    const startRecording = async()=>{
        setInputType("mic");
        const stream = await navigator.mediaDevices.getUserMedia({
            audio:true,
        });

        const audioContext = new AudioContext();
        const source = audioContext.createMediaStreamSource(stream);
        const analyser = audioContext.createAnalyser();

        analyser.fftSize = 2048;

        source.connect(analyser);

        audioContextRef.current = audioContext;
        analyserRef.current = analyser;

        readSignalData();

        console.log("Microphone stream:", stream);
        setIsRecording(true);
    }

    const readSignalData =()=>{
        const analyser = analyserRef.current;
        const canvas = canvasRef.current;
        const freqCanvas = freqCanvasRef.current;
        const digitalCanvas = digitalCanvasRef.current;

        if (!analyser || !canvas) return;

        const canvasCtx = canvas.getContext("2d");
        const digitalCtx = digitalCanvas.getContext("2d");
        const bufferLength = analyser.fftSize;
        const dataArray = new Uint8Array(bufferLength);
        const freqCtx = freqCanvas.getContext("2d")

        const update =() =>{
            if (isPausedRef.current) {
                requestAnimationFrame(update);
                return;
            }

            analyser.getByteTimeDomainData(dataArray);
            canvasCtx.clearRect(0,0,canvas.width,canvas.height);
            canvasCtx.beginPath();
            const step = 20;
            const sliceWidth = canvas.width / (bufferLength / step);
            let x = 0;

            for (let i = 0; i < bufferLength; i+=step) {
                const v = dataArray[i] / 128.0;
                const y = (v * canvas.height ) / 2;
                if (i === 0) {
                    canvasCtx.moveTo(x, y);
                } else {
                    canvasCtx.lineTo(x, y);
                }
                x += sliceWidth;
            }

            canvasCtx.stroke();

            digitalCtx.clearRect(0, 0, digitalCanvas.width, digitalCanvas.height);
            const stepWidth = digitalCanvas.width / (bufferLength / step);
            let dx = 0;

            digitalCtx.beginPath();

            for (let i = 0; i < bufferLength; i+=step) {
            const value = dataArray[i] / 255;
            const dy = digitalCanvas.height - value * digitalCanvas.height ;

            digitalCtx.rect(dx, dy, 2, 2);

            dx += stepWidth;
            }

            digitalCtx.fill();

            const freqData = new Uint8Array(analyser.frequencyBinCount);
            analyser.getByteFrequencyData(freqData);

            freqCtx.clearRect(0, 0, freqCanvas.width, freqCanvas.height);
            //remove step?
            const barWidth = freqCanvas.width / freqData.length;
            let fx = 0;
            // or make i ->i+=step or i++
            for (let i = 0; i < freqData.length; i++) {
            const value = freqData[i] / 255;
            const barHeight = value * freqCanvas.height;

            freqCtx.fillRect(
                fx,
                freqCanvas.height - barHeight,
                barWidth,
                barHeight
            );
            fx += barWidth;
            }
            freqCtx.fillStyle = "lime";
            requestAnimationFrame(update);
        };
        update();
    };

    const stopRecording = async()=>{
        setIsRecording(false);
    }

    const handleAudioUpload = async (event) =>{
        const file = event.target.files[0];
        setAudioFile(file);

        if (!file) return;

        if(file){
            console.log("uploaded file:", file);
        }
        setInputType("file");

        const arrayBuffer = await file.arrayBuffer();

        // Try to manually parse WAV if it's our encoded file
        let decodedBuffer;
        if (file.name === "encoded.wav") {
            console.log("Manually parsing encoded WAV file");
            decodedBuffer = parseWavFile(arrayBuffer);
        } else {
            const audioContext = new AudioContext();
            decodedBuffer = await audioContext.decodeAudioData(arrayBuffer.slice());
        }

        const audioContext = new AudioContext();
        const analyser = audioContext.createAnalyser();
        analyser.fftSize=2048;
        setAudioBuffer(decodedBuffer);

        console.log("Uploaded buffer first 10 samples:", decodedBuffer.getChannelData(0).slice(0, 10));

        const audio = new Audio(URL.createObjectURL(file));
        audioElementRef.current = audio;

        const source = audioContext.createMediaElementSource(audio);

        source.connect(analyser);
        analyser.connect(audioContext.destination);

        audioContextRef.current = audioContext;
        analyserRef.current = analyser;

        audio.play();

        readSignalData();
    };

    const parseWavFile = (arrayBuffer) => {
        const view = new DataView(arrayBuffer);

        // Check WAV header
        const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
        if (riff !== "RIFF") throw new Error("Not a RIFF file");

        const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
        if (wave !== "WAVE") throw new Error("Not a WAVE file");

        // Find data chunk
        let offset = 12;
        while (offset < arrayBuffer.byteLength - 8) {
            const chunkId = String.fromCharCode(view.getUint8(offset), view.getUint8(offset+1), view.getUint8(offset+2), view.getUint8(offset+3));
            const chunkSize = view.getUint32(offset + 4, true);

            if (chunkId === "data") {
                // Read 16-bit samples
                const sampleCount = chunkSize / 2;
                const samples = new Float32Array(sampleCount);

                let sampleOffset = offset + 8;
                for (let i = 0; i < sampleCount; i++) {
                    const intSample = view.getInt16(sampleOffset, true);
                    samples[i] = intSample / 32767;
                    sampleOffset += 2;
                }

                // Create AudioBuffer
                const audioContext = new AudioContext();
                const buffer = audioContext.createBuffer(1, sampleCount, 44100); // Assume 44.1kHz mono
                buffer.getChannelData(0).set(samples);

                return buffer;
            }

            offset += 8 + chunkSize;
        }

        throw new Error("No data chunk found");
    };

    const binaryToText = (binary) => {
        let result = "";

        for (let i = 0; i < binary.length; i += 8) {
            const byte = binary.slice(i, i + 8);
            result += String.fromCharCode(parseInt(byte, 2));
        }

        return result;
    };

    const textToBinary = (text) => {
        let binary = "";

        for (let i = 0; i < text.length; i ++) {
            let charCode = text.charCodeAt(i);
            let bin = charCode.toString(2).padStart(8,"0");

            binary +=bin;
        }

        return binary;
    };



    const encodeAudio = () => {
        if (!audioBuffer || !message) {
            alert("Upload audio and enter message");
            return;
        }

        const binaryMessage = textToBinary(message + "###");

        if (binaryMessage.length > audioBuffer.length) {
            alert("Message too long for this audio file");
            return;
        }

        const channelData = audioBuffer.getChannelData(0);

        console.log("Original first 10 samples:", channelData.slice(0, 10));
        console.log("Binary message:", binaryMessage);

        for (let i = 0; i < binaryMessage.length; i++) {
            let sample = channelData[i];

            // convert float → 16-bit int
            let intSample = Math.round(sample * 32767);
            
            // modify LSB safely
            intSample = (intSample & ~1) | Number(binaryMessage[i]);

            // convert back
            channelData[i] = intSample / 32767;
        }

        console.log("Modified first 10 samples:", channelData.slice(0, 10));
        alert("Message encoded successfully!");
        //playModifiedAudio();
    };

    const decodeAudio = () => {
        if (!audioBuffer) {
            alert("Upload encoded audio first");
            return;
        }

        const channelData = audioBuffer.getChannelData(0);

        let binaryMessage = "";

        // Read a reasonable limit of bits (e.g., 8000 bits = ~1000 characters)
        const maxBits = 8000;
        const limit = Math.min(maxBits, channelData.length);

        console.log("Decoding first 10 samples:", channelData.slice(0, 10));

        for (let i = 0; i < limit; i++) {
            let sample = channelData[i];

            // Convert float → int
            let intSample = Math.round(sample * 32767);

            // Extract LSB
            let bit = intSample & 1;

            binaryMessage += bit;

            // Stop if we find the terminator
            if (binaryMessage.length >= 24 && binaryMessage.endsWith("001000110010001100100011")) {
                break;
            }
        }

        console.log("Extracted binary:", binaryMessage.substring(0, 50) + "...");

        // Convert binary → text
        const message = binaryToText(binaryMessage);
        const cleanMessage = message.split("###")[0];

        console.log("Decoded message:", cleanMessage);
        setDecodedMessage(cleanMessage);
    };

    const testEncodeDecode = () => {
        if (!audioBuffer || !message) {
            alert("Upload audio and enter message first");
            return;
        }

        console.log("=== TESTING ENCODE/DECODE IN MEMORY ===");

        // Create a copy of the original buffer
        const originalData = audioBuffer.getChannelData(0).slice();

        // Encode
        const binaryMessage = textToBinary(message + "###");
        const channelData = audioBuffer.getChannelData(0);

        for (let i = 0; i < binaryMessage.length && i < channelData.length; i++) {
            let sample = channelData[i];

            let intSample = Math.round(sample * 32767);
            intSample = (intSample & ~1) | Number(binaryMessage[i]);
            channelData[i] = intSample / 32767;
        }

        // Decode immediately
        let decodedBinary = "";
        for (let i = 0; i < binaryMessage.length && i < channelData.length; i++) {
            let sample = channelData[i];

            let intSample = Math.round(sample * 32767);
            let bit = intSample & 1;
            decodedBinary += bit;
        }

        // Restore original data
        for (let i = 0; i < originalData.length; i++) {
            audioBuffer.getChannelData(0)[i] = originalData[i];
        }

        const decodedMessage = binaryToText(decodedBinary).split("###")[0];
        console.log("Original message:", message);
        console.log("Decoded message:", decodedMessage);
        console.log("Match:", message === decodedMessage);

        alert(`Test result: ${message === decodedMessage ? "SUCCESS" : "FAILED"}`);
    };

    const downloadAudio = () => {

        const buffer = audioBuffer;
        const length = buffer.length * buffer.numberOfChannels * 2;
        const arrayBuffer = new ArrayBuffer(44 + length);
        const view = new DataView(arrayBuffer);

        const bytesPerSample = 2;
        const blockAlign = buffer.numberOfChannels * bytesPerSample;
        const byteRate = buffer.sampleRate * blockAlign;

        // Simple WAV header
        const writeString = (view, offset, str) => {
            for (let i = 0; i < str.length; i++) {
                view.setUint8(offset + i, str.charCodeAt(i));
            }
        };

        writeString(view, 0, "RIFF");
        view.setUint32(4, 36 + length, true);
        writeString(view, 8, "WAVE");
        writeString(view, 12, "fmt ");
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, buffer.sampleRate, true);
        view.setUint32(28, byteRate, true);
        view.setUint16(32, blockAlign, true);
        view.setUint16(34, 16, true);
        writeString(view, 36, "data");
        view.setUint32(40, length, true);

        let offset = 44;

        for (let i = 0; i < buffer.length; i++) {
            let sample = buffer.getChannelData(0)[i];
            sample = Math.max(-1, Math.min(1, sample));

            // Convert to 16-bit int, preserving LSB modifications
            let intSample = Math.round(sample * 32767);
            view.setInt16(offset, intSample, true);
            offset += 2;
        }

        const blob = new Blob([view], { type: "audio/wav" });
        const url = URL.createObjectURL(blob);

        const a = document.createElement("a");
        a.href = url;
        a.download = "encoded.wav";
        a.click();
    };

      return (
        <div>
            <h2>Audio input</h2>

            <button onClick={startRecording}>
                Start Microphone
            </button>

            <button onClick={stopRecording}>
                Stop Microphone
            </button>

            <p>
                Status: {isRecording ? "Recording..." : "Stopped"}
            </p>
            <hr/>

            <h3>upload an audio file</h3>

            <input
                type="file"
                accept="audio/*" 
                onChange={handleAudioUpload}
            />
            {
                audioFile && (
                    <p>Loaded: {audioFile.name}</p>
                )
            }
            <p>Current Input: {inputType}</p>
            <h3>Controls</h3>

            <button onClick={() => {
                setIsPaused(false)
                isPausedRef.current=false;
                if (inputType === "file" && audioElementRef.current) {
                    audioElementRef.current.play();
                }

                if (inputType === "mic" && audioContextRef.current) {
                    audioContextRef.current.resume();
                }
            }}>Resume</button>

            <button onClick={() =>{
                setIsPaused(true)
                isPausedRef.current=true;
                if (inputType === "file" && audioElementRef.current) {
                    audioElementRef.current.pause();
                }

                if (inputType === "mic" && audioContextRef.current) {
                    audioContextRef.current.suspend();
                }

            }}>Pause</button>

            <h3>Analog Signal</h3>
            <canvas
                ref={canvasRef}
                width={700}
                height={200}
                style={{ border: "1px solid black", marginTop: "20px" }}
                ></canvas>
            <h3>Digital Signal</h3>
            <canvas
                ref={digitalCanvasRef}
                width={700}
                height={200}
                style={{ border: "1px solid black", marginTop: "20px" }}
                ></canvas>
            <h3>Frequency spectrum</h3>
            <canvas
                ref={freqCanvasRef}
                width={700}
                height={200}
                style={{ border: "1px solid black", marginTop: "20px" }}
                ></canvas>
            <h3>Secret Message</h3>
            <input
                type="text"
                placeholder="Enter secret message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                />
            <button onClick={encodeAudio}>
                Encode Message
            </button>

            <button onClick={downloadAudio}>
                Download Encoded Audio
            </button>

            <button onClick={decodeAudio}>
                Decode Message
            </button>

            <button onClick={testEncodeDecode}>
                Test Encode/Decode (In Memory)
            </button>

            <p>Decoded Message: {decodedMessage}</p>
        </div>
    );
}

export default AudioRecorder;