import { GoogleGenAI, Modality, type Session, type Blob } from '@google/genai';
import type { MutableRefObject } from 'react';

const getGoogleAI = () => new GoogleGenAI({
  apiKey: (process.env.GEMINI_API_KEY || process.env.API_KEY) as string,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

async function withRetry<T>(operation: () => Promise<T>, maxRetries = 3, initialDelay = 1000): Promise<T> {
  let attempt = 0;
  while (attempt < maxRetries) {
    try {
      return await operation();
    } catch (error: any) {
      attempt++;
      console.error(`Attempt ${attempt} failed:`, error);
      const isRetryable = error.status === 503 || error.status === 429 || 
                          error.message?.includes('503') || error.message?.includes('429') ||
                          error.message?.includes('temporarily overloaded') || error.message?.includes('high demand');
      if (attempt >= maxRetries || !isRetryable) {
        throw error;
      }
      const delay = initialDelay * Math.pow(2, attempt - 1);
      console.log(`Waiting ${delay}ms before retrying...`);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  throw new Error("Maximum retries reached");
}

// Audio encoding helper functions
function encode(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function createBlob(data: Float32Array): Blob {
  const l = data.length;
  const int16 = new Int16Array(l);
  for (let i = 0; i < l; i++) {
    int16[i] = data[i] * 32768;
  }
  return {
    data: encode(new Uint8Array(int16.buffer)),
    mimeType: 'audio/pcm;rate=16000',
  };
}

export function encodeWAV(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  function writeString(view: DataView, offset: number, string: string) {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  }

  /* RIFF identifier */
  writeString(view, 0, 'RIFF');
  /* file length */
  view.setUint32(4, 36 + samples.length * 2, true);
  /* RIFF type */
  writeString(view, 8, 'WAVE');
  /* format chunk identifier */
  writeString(view, 12, 'fmt ');
  /* format chunk length */
  view.setUint32(16, 16, true);
  /* sample format (raw) */
  view.setUint16(20, 1, true);
  /* channel count */
  view.setUint16(22, 1, true);
  /* sample rate */
  view.setUint32(24, sampleRate, true);
  /* byte rate (sample rate * block align) */
  view.setUint32(28, sampleRate * 2, true);
  /* block align (channel count * bytes per sample) */
  view.setUint16(32, 2, true);
  /* bits per sample */
  view.setUint16(34, 16, true);
  /* data chunk identifier */
  writeString(view, 36, 'data');
  /* chunk length */
  view.setUint32(40, samples.length * 2, true);

  /* float to 16Bit PCM */
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    let s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
  }

  return buffer;
}

export async function detectLanguageAndDialectFromAudio(audioData: { mimeType: string; data: string }): Promise<{ language: string; dialect: string; confidence: string }> {
  const prompt = `Hãy phân tích tệp âm thanh này và xác định ngôn ngữ cùng với phương ngữ/giọng vùng miền chính của người nói (đặc biệt chú ý đến các phương ngữ tiếng Việt như miền Bắc, miền Trung, miền Nam).
Trả về một đối tượng JSON duy nhất có dạng:
{
  "language": "Ngôn ngữ chính (ví dụ: Tiếng Việt, Tiếng Anh...)",
  "dialect": "Phương ngữ/Giọng vùng miền chi tiết (ví dụ: Giọng Bắc, Giọng Nam, Giọng Trung...)",
  "confidence": "Độ tự tin (Cao/Trung bình/Thấp)"
}
Không trả về bất kỳ văn bản nào khác ngoài JSON.`;

  try {
    const ai = getGoogleAI();
    const response = await withRetry(() => ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: [{
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: audioData.mimeType,
              data: audioData.data,
            },
          },
        ],
      }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT" as any,
          properties: {
            language: { type: "STRING" as any },
            dialect: { type: "STRING" as any },
            confidence: { type: "STRING" as any }
          },
          required: ["language", "dialect", "confidence"]
        }
      }
    }));
    const text = response.text || "{}";
    const cleaned = text.trim().replace(/^```json\s*/, '').replace(/```$/, '').trim();
    return JSON.parse(cleaned);
  } catch (error) {
    console.error(`Error detecting language/dialect:`, error);
    return {
      language: "Tiếng Việt",
      dialect: "Tự động phát hiện (Miền Bắc/Trung/Nam)",
      confidence: "Thấp"
    };
  }
}

export async function detectLanguageAndDialectFromText(text: string): Promise<{ language: string; dialect: string; confidence: string }> {
  const prompt = `Dựa trên văn bản ghi âm dưới đây (có thể chứa từ ngữ địa phương hoặc phát âm vùng miền), hãy phân tích và xác định ngôn ngữ cùng với phương ngữ/giọng vùng miền chính của người nói (đặc biệt phân loại giọng miền Bắc, miền Trung, hoặc miền Nam của Việt Nam).
Trả về một đối tượng JSON duy nhất có dạng:
{
  "language": "Ngôn ngữ chính (ví dụ: Tiếng Việt, Tiếng Anh...)",
  "dialect": "Phương ngữ/Giọng vùng miền (ví dụ: Giọng Bắc, Giọng Nam, Giọng Trung...)",
  "confidence": "Độ tự tin (Cao/Trung bình/Thấp)"
}
Không trả về bất kỳ văn bản nào khác ngoài JSON.

Văn bản:
---
${text}
---`;

  try {
    const ai = getGoogleAI();
    const response = await withRetry(() => ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT" as any,
          properties: {
            language: { type: "STRING" as any },
            dialect: { type: "STRING" as any },
            confidence: { type: "STRING" as any }
          },
          required: ["language", "dialect", "confidence"]
        }
      }
    }));
    const resText = response.text || "{}";
    const cleaned = resText.trim().replace(/^```json\s*/, '').replace(/```$/, '').trim();
    return JSON.parse(cleaned);
  } catch (error) {
    console.error(`Error detecting language/dialect from text:`, error);
    return {
      language: "Tiếng Việt",
      dialect: "Tự động phát hiện",
      confidence: "Thấp"
    };
  }
}

export async function startTranscriptionSession(
  stream: MediaStream, 
  onTranscriptionUpdate: (text: string) => void,
  onAudioData: (data: Float32Array) => void,
  audioContextRef: MutableRefObject<AudioContext | null>
): Promise<Session> {
  const ai = getGoogleAI();
  
  const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
  audioContextRef.current = new AudioContext({ sampleRate: 16000 });
  
  const source = audioContextRef.current.createMediaStreamSource(stream);
  const scriptProcessor = audioContextRef.current.createScriptProcessor(4096, 1, 1);
  
  // --- Audio Processing Nodes ---
  const analyser = audioContextRef.current.createAnalyser();
  analyser.fftSize = 2048;

  const gainNode = audioContextRef.current.createGain();
  const noiseFilter = audioContextRef.current.createBiquadFilter();
  noiseFilter.type = 'lowpass';
  noiseFilter.frequency.value = 8000; // Lọc bỏ các tần số cao hơn 8kHz

  // --- Connect the audio graph ---
  // source -> analyser -> gainNode -> noiseFilter -> scriptProcessor -> destination (for Gemini)
  source.connect(analyser);
  analyser.connect(gainNode);
  gainNode.connect(noiseFilter);
  noiseFilter.connect(scriptProcessor);
  scriptProcessor.connect(audioContextRef.current.destination);

  let currentTranscription = '';

  const sessionPromise = withRetry(() => ai.live.connect({
    model: 'gemini-3.1-flash-live-preview',
    callbacks: {
      onopen: () => {
        console.log('Session opened.');
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        scriptProcessor.onaudioprocess = (audioProcessingEvent) => {
          const inputData = audioProcessingEvent.inputBuffer.getChannelData(0);

          // --- Dynamic Gain Logic ---
          analyser.getByteTimeDomainData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const value = (dataArray[i] - 128) / 128.0; // convert to -1.0 to 1.0
            sum += value * value;
          }
          const rms = Math.sqrt(sum / dataArray.length);

          const NOISE_THRESHOLD = 0.01;
          const TARGET_VOLUME = 0.1;
          const MAX_GAIN = 5.0;

          if (rms > NOISE_THRESHOLD) {
            let gain = TARGET_VOLUME / rms;
            gain = Math.min(gain, MAX_GAIN); // Clamp gain to avoid extreme amplification
            // Smoothly change gain to avoid clicks
            gainNode.gain.setTargetAtTime(gain, audioContextRef.current!.currentTime, 0.05);
          } else {
             // If below threshold, it's likely noise, so don't amplify
            gainNode.gain.setTargetAtTime(1.0, audioContextRef.current!.currentTime, 0.1);
          }


          // The inputData here is already processed by the gain and filter nodes
          onAudioData(inputData);
          const pcmBlob = createBlob(inputData);

          sessionPromise.then((session) => {
            session.sendRealtimeInput({ audio: pcmBlob });
          }).catch(err => {
            console.error("Error sending realtime input:", err);
          });
        };
      },
      onmessage: (message) => {
        if (message.serverContent?.inputTranscription) {
          const text = message.serverContent.inputTranscription.text;
          if(text) {
              onTranscriptionUpdate(text);
              currentTranscription += text;
          }
        }
        if (message.serverContent?.turnComplete) {
            console.log('Turn complete. Full transcription:', currentTranscription);
            currentTranscription = '';
        }
      },
      onerror: (e) => {
        console.error('Session error:', e);
        // This error will propagate and be caught by the calling function in App.tsx
        throw new Error('Network error');
      },
      onclose: (e) => {
        console.log('Session closed.');
        source.disconnect();
        scriptProcessor.disconnect();
        if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
          audioContextRef.current.close();
        }
      },
    },
    config: {
      systemInstruction: 'Bạn là chuyên gia phiên âm AI, ghi lại hội thoại tiếng Việt. Ưu tiên hàng đầu là tốc độ và không bỏ sót nội dung. Nếu gặp từ khó hoặc không rõ, hãy đưa ra phỏng đoán tốt nhất và tiếp tục ngay lập tức. Quan trọng: Nếu bạn không chắc chắn về một từ hoặc cụm từ, hãy đặt nó trong dấu ngoặc vuông kép, ví dụ: [[từ không chắc chắn]]. Điều này giúp người dùng dễ dàng kiểm tra lại. Đừng để bị kẹt lại bởi một từ.',
      inputAudioTranscription: {},
      responseModalities: [Modality.AUDIO], // Required for native audio model
    },
  }));

  return sessionPromise;
}

export async function transcribeAudioFile(
  audioData: { mimeType: string; data: string },
  detectedInfo?: { language: string; dialect: string }
): Promise<string> {
  let dialectNote = '';
  if (detectedInfo) {
    dialectNote = `\nLƯU Ý ĐẶC BIỆT: Tệp âm thanh đã được phân tích và phát hiện sử dụng ngôn ngữ ${detectedInfo.language} (${detectedInfo.dialect}). Vui lòng nhận diện và phiên âm chính xác các đại từ, từ ngữ địa phương hoặc các phát âm đặc thù vùng miền tương ứng sang dạng chữ viết chuẩn, chính xác theo ngữ cảnh hội thoại.`;
  }

  const prompt = `Vui lòng phiên âm tệp âm thanh này sang tiếng Việt với độ chính xác cao nhất có thể.${dialectNote}
Phân biệt những người nói khác nhau và định dạng bản ghi dưới dạng kịch bản hội thoại, mỗi lượt nói trên một dòng riêng (ví dụ: "Người nói 1: ...", "Người nói 2: ..."). Hãy chú ý đến từng chi tiết. Quan trọng: Nếu bạn không chắc chắn về một từ hoặc cụm từ, hãy đặt nó trong dấu ngoặc vuông kép, ví dụ: [[từ không chắc chắn]], để người dùng có thể dễ dàng nhận biết và kiểm tra lại.`;

  try {
    const ai = getGoogleAI();
    const response = await withRetry(() => ai.models.generateContent({
      model: 'gemini-3.5-flash',
      // FIX: The 'contents' property for a multimodal request expects an array of Content objects.
      contents: [{
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: audioData.mimeType,
              data: audioData.data,
            },
          },
        ],
      }],
    }));
    return response.text;
  } catch (error) {
    console.error(`Error transcribing audio file:`, error);
    throw new Error('Failed to transcribe audio file with Gemini API.');
  }
}

export async function formatTranscription(rawText: string, detectedInfo?: { language: string; dialect: string }): Promise<string> {
  let dialectNote = '';
  if (detectedInfo) {
    dialectNote = `\nLƯU Ý ĐẶC BIỆT: Hội thoại được ghi nhận bằng ngôn ngữ ${detectedInfo.language} (${detectedInfo.dialect}). Hãy chuẩn hóa chính xác các từ địa phương, từ nói lái, viết tắt hoặc phát âm đặc thù sang tiếng Việt chuẩn mà vẫn giữ nguyên tự nhiên và ngữ cảnh ban đầu của kịch bản.`;
  }

  const prompt = `Dựa vào bản ghi hội thoại thô sau đây, hãy định dạng lại nó thành một kịch bản rõ ràng. Phân biệt những người nói khác nhau và thêm nhãn cho họ (ví dụ: "Người nói 1:", "Người nói 2:", hoặc tên nếu có thể xác định). Đảm bảo rằng mỗi lượt nói của một người nằm trên một dòng riêng. Giữ nguyên văn bản gốc, chỉ thêm định dạng và nhãn người nói.${dialectNote}

Bản ghi thô:
---
${rawText}
---
`;
  try {
    const ai = getGoogleAI();
    const response = await withRetry(() => ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: prompt,
    }));
    return response.text;
  } catch (error) {
    console.error(`Error formatting transcription:`, error);
    throw new Error('Failed to format transcription with Gemini API.');
  }
}


export async function transformText(
  transcription: string, 
  instructionPrompt: string,
  docFormat: 'default' | 'administrative' | 'party' = 'default'
): Promise<string> {
  let formattingInstructions = '';

  if (docFormat === 'administrative') {
    formattingInstructions = `
BẠN PHẢI TRẢ VỀ KẾT QUẢ ĐÃ ĐƯỢC BỌC TRONG CÁC THẺ XML để hệ thống tự động bóc tách và tạo file PDF/Word chuẩn Nghị định 30/2020/NĐ-CP như sau:

<header_left>
[Tên cơ quan cấp trên, ví dụ: ỦY BAN NHÂN DÂN TỈNH KHÁNH HÒA hoặc ghi "CƠ QUAN CHỦ QUẢN"]
[Tên cơ quan/tổ chức ban hành văn bản, viết IN HOA ĐẬM, ví dụ: ỦY BAN NHÂN DÂN HUYỆN DIÊN KHÁNH hoặc tên doanh nghiệp]
[Một dòng chứa đường kẻ nét liền mảnh bằng 1/3 đến 1/2 độ dài của tên cơ quan ban hành, ví dụ: "-------"]
Số: [Lấy số hiệu cuộc họp hoặc điền dạng "..."]/TB-UBND
</header_left>

<header_right>
CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
Độc lập - Tự do - Hạnh phúc
[Một dòng chứa đường kẻ nét liền mảnh dài bằng độ dài dòng tiêu ngữ, ví dụ: "-----------------------"]
[Địa danh, ngày tháng năm hiện tại hoặc ngày họp, ví dụ: Hà Nội, ngày 17 tháng 07 năm 2026]
</header_right>

<title>
THÔNG BÁO
Về việc kết luận cuộc họp...
</title>

<content>
[Toàn bộ nội dung văn bản chi tiết sử dụng hệ thống số phân cấp 1., 1.1., 1.1.1., 2. Văn phong trang trọng chuẩn hành chính, không dùng ký tự markdown hoa thị. Hãy viết các tiêu đề mục rõ ràng, thụt lề đầu dòng thích hợp]
</content>

<footer_left>
Nơi nhận:
- Như trên;
- Ban Giám đốc (nếu là cty) / Thường trực UBND (nếu là nhà nước);
- Lưu: VT, VP.
</footer_left>

<footer_right>
[Quyền hạn/Chức vụ người ký viết IN HOA ĐẬM, ví dụ: CHỦ TỊCH hoặc KT. CHỦ TỊCH / PHÓ CHỦ TỊCH hoặc GIÁM ĐỐC]


[Họ tên người ký viết thường đứng đậm, ví dụ: Nguyễn Văn A]
</footer_right>

Lưu ý: Bạn phải bọc đúng và đầy đủ các thẻ trên, không thêm bất kỳ chữ nào khác ở bên ngoài các thẻ. Trong phần <content>, hãy chuyển ngữ văn phong cuộc họp thành văn phong quyết định hành chính chuẩn, súc tích.
`;
  } else if (docFormat === 'party') {
    formattingInstructions = `
BẠN PHẢI TRẢ VỀ KẾT QUẢ ĐÃ ĐƯỢC BỌC TRONG CÁC THẺ XML để hệ thống tự động bóc tách và tạo file PDF/Word chuẩn Hướng dẫn số 05-HD/VPTW ngày 27/5/2026 của Văn phòng Trung ương Đảng về thể thức và kỹ thuật trình bày văn bản của Đảng như sau:

<header_left>
[Tên Đảng bộ cấp trên, ví dụ: ĐẢNG BỘ TỈNH KHÁNH HÒA]
[Tên tổ chức/cấp ủy ban hành văn bản viết IN HOA ĐẬM, ví dụ: ĐẢNG ỦY XÃ DIÊN LÂM hoặc CHI BỘ VĂN PHÒNG]
[Một dòng chứa đường kẻ nét liền mảnh bằng 1/3 đến 1/2 độ dài dòng chữ, ví dụ: "-----"]
Số: [Ghi số hiệu văn bản phù hợp hoặc "..."]/TB-ĐU
</header_left>

<header_right>
ĐẢNG CỘNG SẢN VIỆT NAM
[Một dòng chứa đường kẻ nét liền mảnh bằng dòng chữ trên, ví dụ: "----------------------"]
[Địa danh, ngày tháng năm hiện tại hoặc ngày họp, ví dụ: Khánh Hòa, ngày 17 tháng 07 năm 2026]
</header_right>

<title>
THÔNG BÁO KẾT LUẬN
[Trích yếu nội dung viết thường, đậm, ví dụ: của Thường trực Đảng ủy xã tại cuộc họp ngày 17/7/2026]
</title>

<content>
[Toàn bộ nội dung văn bản chi tiết sử dụng từ ngữ chuẩn Đảng cộng sản như "quán triệt", "chỉ đạo", "đồng chí", "chi bộ", "đảng viên". Phân chia các đề mục chuẩn xác bằng số 1., 2., 3., không dùng ký tự hoa thị markdown]
</content>

<footer_left>
Nơi nhận:
- Thường trực Huyện ủy (để b/c);
- Các chi bộ trực thuộc;
- Lưu VP.
</footer_left>

<footer_right>
[Quyền hạn/Chức vụ người ký viết IN HOA ĐẬM, ví dụ: T/M ĐẢNG ỦY / BÍ THƯ hoặc T/M BAN THƯỜNG VỤ / PHÓ BÍ THƯ]


[Họ tên người ký viết thường đứng đậm, ví dụ: Trần Văn B]
</footer_right>

Lưu ý: Bạn phải bọc đúng và đầy đủ các thẻ trên, không thêm bất kỳ chữ nào khác ở bên ngoài các thẻ. Trong phần <content>, hãy dùng ngôn ngữ chỉ đạo chính trị trang trọng, quyết đoán của Đảng.
`;
  }

  const prompt = `
    ${instructionPrompt.includes('{{TRANSCRIPTION}}') ? instructionPrompt.replace('{{TRANSCRIPTION}}', `\n\n${transcription}\n\n`) : `${instructionPrompt}\n\n---\nBẢN GHI CUỘC TRÒ CHUYỆN:\n---\n${transcription}`}

    ${formattingInstructions}

    Lưu ý quan trọng: Nếu trong bản ghi bên trên có bất kỳ từ hoặc cụm từ nào được đặt trong dấu ngoặc vuông kép (ví dụ: [[từ không chắc chắn]]), hãy bỏ qua các dấu ngoặc đó và chỉ sử dụng văn bản bên trong để tạo tài liệu.
  `;

  try {
    const ai = getGoogleAI();
    const response = await withRetry(() => ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: prompt,
    }));
    return response.text;
  } catch (error) {
    console.error(`Error generating content:`, error);
    throw new Error('Failed to transform text with Gemini API.');
  }
}