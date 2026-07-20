import React, { useState, useRef, useCallback, useEffect } from 'react';
import { type Session } from '@google/genai';
import { startTranscriptionSession, transformText, transcribeAudioFile, formatTranscription, detectLanguageAndDialectFromAudio, detectLanguageAndDialectFromText, encodeWAV } from './services/geminiService.ts';
import { signInWithGoogle, signOut, type AuthState, type User } from './services/authService.ts';
import { DOCUMENT_TYPES, TRANSFORMATION_PROMPTS, type DocumentTypeInfo } from './constants.tsx';
import { MicrophoneIcon, StopIcon, DocumentTextIcon, SparklesIcon, ClipboardIcon, LoadingSpinnerIcon, UploadIcon, Cog6ToothIcon, TrashIcon, PencilIcon, ChevronDownIcon, ChevronUpIcon, ArrowUTurnLeftIcon, ArchiveBoxIcon, GoogleIcon, BookOpenIcon, PlusIcon, BookmarkSquareIcon, QuestionMarkCircleIcon, XMarkIcon, PdfIcon } from './components/Icons.tsx';

interface ReplacementRule {
  id: string;
  find: string;
  replace: string;
}

interface CustomTemplate {
  id: string;
  name: string;
  prompt: string;
}

interface DetectedInfo {
  language: string;
  dialect: string;
  confidence: string;
}

interface ParsedDocument {
  headerLeft: string;
  headerRight: string;
  title: string;
  content: string;
  footerLeft: string;
  footerRight: string;
}

const parseDocumentTags = (text: string): ParsedDocument | null => {
  if (!text) return null;
  const headerLeftMatch = text.match(/<header_left>([\s\S]*?)<\/header_left>/);
  const headerRightMatch = text.match(/<header_right>([\s\S]*?)<\/header_right>/);
  const titleMatch = text.match(/<title>([\s\S]*?)<\/title>/);
  const contentMatch = text.match(/<content>([\s\S]*?)<\/content>/);
  const footerLeftMatch = text.match(/<footer_left>([\s\S]*?)<\/footer_left>/);
  const footerRightMatch = text.match(/<footer_right>([\s\S]*?)<\/footer_right>/);

  if (headerLeftMatch || headerRightMatch || titleMatch || contentMatch || footerLeftMatch || footerRightMatch) {
    return {
      headerLeft: (headerLeftMatch?.[1] || '').trim(),
      headerRight: (headerRightMatch?.[1] || '').trim(),
      title: (titleMatch?.[1] || '').trim(),
      content: (contentMatch?.[1] || '').trim(),
      footerLeft: (footerLeftMatch?.[1] || '').trim(),
      footerRight: (footerRightMatch?.[1] || '').trim(),
    };
  }
  return null;
};

const REWIND_SECONDS = 10;
const SAMPLE_RATE = 16000;
const CHUNK_SIZE = 4096;
const MAX_BUFFER_CHUNKS = Math.ceil(REWIND_SECONDS * SAMPLE_RATE / CHUNK_SIZE);

const escapeHtml = (unsafe: string) => {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

const formatPrintHeaderLeft = (text: string, format: string) => {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  return lines.map((line, idx) => {
    if (line.includes('---') || line.includes('___') || line === '-------' || line === '-----') {
      return `<div style="text-align: center; margin: 5px 0 8px 0;"><hr align="center" width="100" size="1" color="black" style="margin: 0 auto; border: none; border-top: 1px solid black;" /></div>`;
    }
    if (format === 'party') {
      if (idx === 0) {
        return `<div style="font-size: 13pt; color: #000000;">${line.toUpperCase()}</div>`;
      } else if (idx === 1) {
        return `<div style="font-size: 13pt; font-weight: bold; color: #000000; margin-top: 2px;">${line.toUpperCase()}</div>`;
      } else {
        return `<div style="font-size: 13pt; color: #000000; margin-top: 3px;">${line}</div>`;
      }
    } else {
      if (idx === 0) {
        return `<div style="font-size: 12pt; color: #000000;">${line.toUpperCase()}</div>`;
      } else if (idx === 1) {
        return `<div style="font-size: 12pt; font-weight: bold; color: #000000; margin-top: 2px;">${line.toUpperCase()}</div>`;
      } else {
        return `<div style="font-size: 13pt; color: #000000; margin-top: 3px;">${line}</div>`;
      }
    }
  }).join('');
};

const formatPrintHeaderRight = (text: string, format: string) => {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  return lines.map((line, idx) => {
    if (line.includes('---') || line.includes('___') || line.startsWith('-----')) {
      const width = format === 'administrative' ? '160' : '100';
      return `<div style="text-align: center; margin: 5px 0 8px 0;"><hr align="center" width="${width}" size="1" color="black" style="margin: 0 auto; border: none; border-top: 1px solid black;" /></div>`;
    }
    if (format === 'party') {
      if (idx === 0) {
        return `<div style="font-size: 13pt; font-weight: bold; color: #000000;">${line.toUpperCase()}</div>`;
      } else {
        return `<div style="font-size: 14pt; font-style: italic; color: #000000; margin-top: 6px;">${line}</div>`;
      }
    } else {
      if (idx === 0) {
        return `<div style="font-size: 12pt; font-weight: bold; color: #000000;">${line.toUpperCase()}</div>`;
      } else if (idx === 1) {
        return `<div style="font-size: 13pt; font-weight: bold; color: #000000; margin-top: 2px;">${line}</div>`;
      } else {
        return `<div style="font-size: 14pt; font-style: italic; color: #000000; margin-top: 6px;">${line}</div>`;
      }
    }
  }).join('');
};

const formatPrintTitle = (text: string) => {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  return lines.map((line, idx) => {
    if (idx === 0) {
      return `<div style="font-size: 15pt; font-weight: bold; color: #000000; line-height: 1.4; text-align: center;">${line.toUpperCase()}</div>`;
    }
    return `<div style="font-size: 14pt; font-weight: bold; font-style: italic; color: #000000; line-height: 1.3; margin-top: 5px; text-align: center;">${line}</div>`;
  }).join('');
};

const formatPrintFooterLeft = (text: string) => {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  return lines.map((line, idx) => {
    if (idx === 0) {
      return `<div style="font-size: 12pt; font-weight: bold; font-style: italic; color: #000000; margin-bottom: 5px;">${line}</div>`;
    }
    return `<div style="font-size: 11pt; color: #000000; line-height: 1.3; padding-left: 10px;">${line}</div>`;
  }).join('');
};

const formatPrintFooterRight = (text: string) => {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  return lines.map((line, idx, arr) => {
    if (idx === 0) {
      return `<div style="font-size: 13pt; font-weight: bold; color: #000000;">${line.toUpperCase()}</div>`;
    } else if (idx === arr.length - 1) {
      return `<div style="font-size: 14pt; font-weight: bold; color: #000000; margin-top: 65px;">${line}</div>`;
    } else {
      return `<div style="font-size: 13pt; font-weight: bold; color: #000000; margin-top: 2px;">${line.toUpperCase()}</div>`;
    }
  }).join('');
};

export default function App(): React.JSX.Element {
  const [authState, setAuthState] = useState<AuthState>('UNAUTHENTICATED');
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [transcribedText, setTranscribedText] = useState<string>('');
  const [finalTranscription, setFinalTranscription] = useState<string>('');
  const [editableTranscription, setEditableTranscription] = useState<string>('');
  const [generatedContent, setGeneratedContent] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isLoadingFile, setIsLoadingFile] = useState<boolean>(false);
  const [isFormatting, setIsFormatting] = useState<boolean>(false);
  const [isDetectingLanguage, setIsDetectingLanguage] = useState<boolean>(false);
  const [detectedInfo, setDetectedInfo] = useState<DetectedInfo | null>(null);
  const [docFormat, setDocFormat] = useState<'default' | 'administrative' | 'party'>('default');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const [replacementRules, setReplacementRules] = useState<ReplacementRule[]>([]);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [isRulesExpanded, setIsRulesExpanded] = useState<boolean>(false);
  const [rulesSaved, setRulesSaved] = useState<boolean>(false);
  
  const [customTemplates, setCustomTemplates] = useState<CustomTemplate[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [templatePrompt, setTemplatePrompt] = useState('');
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [isTemplatesExpanded, setIsTemplatesExpanded] = useState<boolean>(false);
  const [templatesSaved, setTemplatesSaved] = useState<boolean>(false);

  const [audioBuffer, setAudioBuffer] = useState<Float32Array[]>([]);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState<boolean>(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);


  const sessionPromiseRef = useRef<Promise<Session> | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const storedRules = localStorage.getItem('replacementRules');
      if (storedRules) setReplacementRules(JSON.parse(storedRules));
      
      const storedTemplates = localStorage.getItem('customTemplates');
      if (storedTemplates) setCustomTemplates(JSON.parse(storedTemplates));
    } catch (e) {
      console.error("Failed to load data from localStorage", e);
    }
  }, []);

  const applyReplacements = useCallback((text: string): string => {
    let processedText = text;
    for (const rule of replacementRules) {
      if (rule.find) {
        try {
          processedText = processedText.replace(new RegExp(rule.find.trim(), 'gi'), rule.replace.trim());
        } catch (e) {
            console.error("Invalid regex in replacement rule:", e);
        }
      }
    }
    return processedText;
  }, [replacementRules]);

  useEffect(() => {
    if (finalTranscription) {
      const processed = applyReplacements(finalTranscription);
      setEditableTranscription(processed);
    }
  }, [finalTranscription, applyReplacements]);

  const handleLogin = async () => {
    setAuthState('AUTHENTICATING');
    setAuthError(null);
    try {
      const loggedInUser = await signInWithGoogle();
      if (loggedInUser) {
        setUser(loggedInUser);
        setAuthState('AUTHORIZED');
      } else {
        setAuthState('UNAUTHORIZED');
        setAuthError('Tài khoản của bạn không được cấp quyền truy cập ứng dụng này.');
      }
    } catch (err) {
      setAuthState('UNAUTHENTICATED');
      setAuthError(err instanceof Error ? err.message : 'Đã xảy ra lỗi khi đăng nhập.');
    }
  };

  const updateTranscription = useCallback((text: string) => {
    setTranscribedText(prev => prev + text);
  }, []);

  const handleAudioData = useCallback((data: Float32Array) => {
    setAudioBuffer(prev => {
        const newBuffer = [...prev, data.slice()];
        if (newBuffer.length > MAX_BUFFER_CHUNKS) {
            return newBuffer.slice(1);
        }
        return newBuffer;
    });
  }, []);

  const stopRecording = useCallback(async () => {
    if (sessionPromiseRef.current) {
      try {
        const session = await sessionPromiseRef.current;
        session.close();
      } catch (e) {
          console.error("Error closing session:", e);
      }
      sessionPromiseRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }

    setIsRecording(false);
    
    if(transcribedText) {
        setIsFormatting(true);
        setIsDetectingLanguage(true);
        setError(null);
        try {
            let detected = null;
            if (audioBuffer.length > 0) {
                try {
                    const totalLength = audioBuffer.reduce((acc, val) => acc + val.length, 0);
                    const concatenated = new Float32Array(totalLength);
                    let offset = 0;
                    for (const chunk of audioBuffer) {
                        concatenated.set(chunk, offset);
                        offset += chunk.length;
                    }
                    const wavBuffer = encodeWAV(concatenated, SAMPLE_RATE);
                    const uint8 = new Uint8Array(wavBuffer);
                    let binary = '';
                    const len = uint8.byteLength;
                    for (let i = 0; i < len; i++) {
                        binary += String.fromCharCode(uint8[i]);
                    }
                    const base64 = btoa(binary);
                    detected = await detectLanguageAndDialectFromAudio({ mimeType: 'audio/wav', data: base64 });
                } catch (e) {
                    console.error("Failed to detect language from audio buffer, falling back to text analysis:", e);
                }
            }
            
            if (!detected) {
                detected = await detectLanguageAndDialectFromText(transcribedText);
            }
            
            setDetectedInfo(detected);
            const formattedText = await formatTranscription(transcribedText, detected);
            setFinalTranscription(formattedText);
        } catch (err) {
            console.error("Error formatting transcription:", err);
            setError("Không thể định dạng bản ghi. Sử dụng bản ghi thô.");
            setFinalTranscription(transcribedText); // Fallback to raw text
        } finally {
            setIsFormatting(false);
            setIsDetectingLanguage(false);
        }
    }
    setTranscribedText('');
  }, [transcribedText, audioBuffer]);
  
  const handleToggleRecording = async () => {
    setError(null);
    if (isRecording) {
      await stopRecording();
    } else {
      setFinalTranscription('');
      setGeneratedContent('');
      setEditableTranscription('');
      setAudioBuffer([]);
      setDetectedInfo(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        
        sessionPromiseRef.current = startTranscriptionSession(stream, updateTranscription, handleAudioData, audioContextRef);
        await sessionPromiseRef.current;

        setIsRecording(true);
      } catch (err) {
        console.error("Error starting recording:", err);
        setError("Không thể truy cập micro. Vui lòng kiểm tra quyền và thử lại.");
      }
    }
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setError(null);
    setFinalTranscription('');
    setGeneratedContent('');
    setEditableTranscription('');
    setAudioBuffer([]);
    setDetectedInfo(null);
    setIsLoadingFile(true);

    try {
      const reader = new FileReader();
      reader.onload = async (loadEvent) => {
        try {
          const base64String = (loadEvent.target?.result as string).split(',')[1];
          const audioData = {
            mimeType: file.type,
            data: base64String,
          };
          
          setIsDetectingLanguage(true);
          const detected = await detectLanguageAndDialectFromAudio(audioData);
          setDetectedInfo(detected);
          setIsDetectingLanguage(false);

          const transcription = await transcribeAudioFile(audioData, detected);
          setFinalTranscription(transcription);
        } catch (err) {
           console.error("Error transcribing file:", err);
           setError("Không thể phiên âm tệp. Tệp có thể quá lớn hoặc định dạng không được hỗ trợ.");
        } finally {
          setIsLoadingFile(false);
          setIsDetectingLanguage(false);
        }
      };
      reader.onerror = () => {
        console.error("Error reading file");
        setError("Đã có lỗi xảy ra khi đọc tệp.");
        setIsLoadingFile(false);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.error("Error processing file:", err);
      setError("Đã xảy ra lỗi khi xử lý tệp của bạn.");
      setIsLoadingFile(false);
    }
    event.target.value = '';
  };
  
  const handleTransform = async (instructionPrompt: string) => {
    if (!editableTranscription) return;
    setIsLoading(true);
    setGeneratedContent('');
    setError(null);
    try {
      const result = await transformText(editableTranscription, instructionPrompt, docFormat);
      setGeneratedContent(result);
    } catch (err) {
      console.error("Error transforming text:", err);
      setError("Đã xảy ra lỗi khi tạo tài liệu. Vui lòng thử lại.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = () => {
    if (!generatedContent) return;
    navigator.clipboard.writeText(generatedContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExportPDF = () => {
    if (!generatedContent) return;
    setIsExportModalOpen(true);
  };

  const getPrintableHTML = () => {
    let title = "Tai_lieu_AI";
    if (docFormat === 'administrative') {
      title = "Van_ban_Hanh_chinh_Nha_nuoc_30_2020";
    } else if (docFormat === 'party') {
      title = "Van_ban_Dang_Huong_dan_05";
    }

    const parsed = parseDocumentTags(generatedContent);
    let bodyHtml = '';

    if (parsed) {
      const headerLeftHtml = formatPrintHeaderLeft(escapeHtml(parsed.headerLeft), docFormat);
      const headerRightHtml = formatPrintHeaderRight(escapeHtml(parsed.headerRight), docFormat);
      const titleHtml = formatPrintTitle(escapeHtml(parsed.title));
      const footerLeftHtml = formatPrintFooterLeft(escapeHtml(parsed.footerLeft));
      const footerRightHtml = formatPrintFooterRight(escapeHtml(parsed.footerRight));

      bodyHtml = `
        <table border="0" cellspacing="0" cellpadding="0" style="width: 100%; border-collapse: collapse; margin-bottom: 25px;">
          <tr>
            <td style="width: 45%; vertical-align: top; text-align: center; font-size: 13pt; font-family: 'Times New Roman', Times, serif; line-height: 1.4; padding: 0; color: #000000;">
              ${headerLeftHtml}
            </td>
            <td style="width: 55%; vertical-align: top; text-align: center; font-size: 13pt; font-family: 'Times New Roman', Times, serif; line-height: 1.4; padding: 0; color: #000000;">
              ${headerRightHtml}
            </td>
          </tr>
        </table>

        <div style="text-align: center; margin-top: 20px; margin-bottom: 30px; font-family: 'Times New Roman', Times, serif;">
          ${titleHtml}
          <div style="text-align: center; margin: 8px 0 0 0;"><hr align="center" width="100" size="1" color="black" style="margin: 0 auto; border: none; border-top: 1px solid black;" /></div>
        </div>

        <div class="content" style="font-family: 'Times New Roman', Times, serif; font-size: 14pt; line-height: 1.5; text-align: justify; color: #000000; white-space: pre-wrap; word-wrap: break-word;">${escapeHtml(parsed.content)}</div>

        <table border="0" cellspacing="0" cellpadding="0" style="width: 100%; border-collapse: collapse; margin-top: 40px; page-break-inside: avoid;">
          <tr>
            <td style="width: 40%; vertical-align: top; text-align: left; font-size: 12pt; font-family: 'Times New Roman', Times, serif; line-height: 1.4; padding: 0; color: #000000;">
              ${footerLeftHtml}
            </td>
            <td style="width: 60%; vertical-align: top; text-align: center; font-size: 14pt; font-family: 'Times New Roman', Times, serif; line-height: 1.4; padding: 0; color: #000000;">
              ${footerRightHtml}
            </td>
          </tr>
        </table>
      `;
    } else {
      bodyHtml = `<div class="content">${escapeHtml(generatedContent)}</div>`;
    }

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <title>${title}</title>
        <meta charset="utf-8" />
        <style>
          @page {
            size: A4;
            margin: 0;
          }
          @media print {
            body {
              margin: 0;
              padding: 0;
              background-color: #ffffff;
            }
            .page {
              box-shadow: none !important;
              border: none !important;
              margin: 0 !important;
              padding-top: 20mm !important;
              padding-bottom: 20mm !important;
              padding-left: 30mm !important;
              padding-right: 15mm !important;
            }
          }
          body {
            font-family: "Times New Roman", Times, serif;
            background-color: #f3f4f6;
            margin: 0;
            padding: 20px;
            display: flex;
            justify-content: center;
          }
          .page {
            background-color: #ffffff;
            width: 210mm;
            min-height: 297mm;
            padding-top: 20mm;
            padding-bottom: 20mm;
            padding-left: 30mm;
            padding-right: 15mm;
            box-sizing: border-box;
            box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
            border: 1px solid #e5e7eb;
          }
          .content {
            font-size: 14pt;
            line-height: 1.5;
            color: #000000;
            white-space: pre-wrap;
            word-wrap: break-word;
            text-align: justify;
          }
        </style>
      </head>
      <body>
        <div class="page">
          ${bodyHtml}
        </div>
        <script>
          window.onload = function() {
            setTimeout(function() {
              try {
                window.print();
              } catch (e) {
                console.error("Print call failed:", e);
              }
            }, 300);
          };
        </script>
      </body>
      </html>
    `;
  };

  const triggerDirectPrint = () => {
    if (!generatedContent) return;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.opacity = '0.01';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const iframeDoc = iframe.contentWindow?.document || iframe.contentDocument;
    if (!iframeDoc) return;

    const htmlContent = getPrintableHTML();
    iframeDoc.open();
    iframeDoc.write(htmlContent);
    iframeDoc.close();

    // Focus and call print on the iframe window
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (e) {
        console.error("Direct iframe print failed:", e);
      }
    }, 500);

    // Safely remove the iframe after 60 seconds to ensure print process completes
    setTimeout(() => {
      try {
        if (iframe && iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      } catch (err) {
        console.error("Error removing print iframe:", err);
      }
    }, 60000);
  };

  const handleDownloadPrintableHTML = () => {
    if (!generatedContent) return;

    let filename = "tai_lieu_ai_in_an.html";
    if (docFormat === 'administrative') {
      filename = "van_ban_hanh_chinh_30_2020.html";
    } else if (docFormat === 'party') {
      filename = "van_ban_dang_huong_dan_05.html";
    }

    const htmlContent = getPrintableHTML();
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportWord = () => {
    if (!generatedContent) return;

    const parsed = parseDocumentTags(generatedContent);
    let bodyHtml = '';

    if (parsed) {
      const headerLeftHtml = formatPrintHeaderLeft(escapeHtml(parsed.headerLeft), docFormat);
      const headerRightHtml = formatPrintHeaderRight(escapeHtml(parsed.headerRight), docFormat);
      const titleHtml = formatPrintTitle(escapeHtml(parsed.title));
      const footerLeftHtml = formatPrintFooterLeft(escapeHtml(parsed.footerLeft));
      const footerRightHtml = formatPrintFooterRight(escapeHtml(parsed.footerRight));

      bodyHtml = `
        <table border="0" cellspacing="0" cellpadding="0" style="width: 100%; border-collapse: collapse; margin-bottom: 25px;">
          <tr>
            <td style="width: 45%; vertical-align: top; text-align: center; font-size: 13pt; font-family: 'Times New Roman', Times, serif; line-height: 1.4; padding: 0;">
              ${headerLeftHtml}
            </td>
            <td style="width: 55%; vertical-align: top; text-align: center; font-size: 13pt; font-family: 'Times New Roman', Times, serif; line-height: 1.4; padding: 0;">
              ${headerRightHtml}
            </td>
          </tr>
        </table>

        <div style="text-align: center; margin-top: 20px; margin-bottom: 30px; font-family: 'Times New Roman', Times, serif;">
          ${titleHtml}
          <div style="text-align: center; margin: 8px 0 0 0;"><hr align="center" width="100" size="1" color="black" style="margin: 0 auto; border: none; border-top: 1px solid black;" /></div>
        </div>

        <div style="font-family: 'Times New Roman', Times, serif; font-size: 14pt; line-height: 1.5; text-align: justify; white-space: pre-wrap;">${escapeHtml(parsed.content)}</div>

        <table border="0" cellspacing="0" cellpadding="0" style="width: 100%; border-collapse: collapse; margin-top: 40px;">
          <tr>
            <td style="width: 40%; vertical-align: top; text-align: left; font-size: 12pt; font-family: 'Times New Roman', Times, serif; line-height: 1.4; padding: 0;">
              ${footerLeftHtml}
            </td>
            <td style="width: 60%; vertical-align: top; text-align: center; font-size: 14pt; font-family: 'Times New Roman', Times, serif; line-height: 1.4; padding: 0;">
              ${footerRightHtml}
            </td>
          </tr>
        </table>
      `;
    } else {
      bodyHtml = `<div style="white-space: pre-wrap;">${escapeHtml(generatedContent)}</div>`;
    }

    const header = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <title>Export Word</title>
        <!--[if gte mso 9]>
        <xml>
          <w:WordDocument>
            <w:View>Print</w:View>
            <w:Zoom>100</w:Zoom>
            <w:DoNotOptimizeForBrowser/>
          </w:WordDocument>
        </xml>
        <![endif]-->
        <style>
          body {
            font-family: 'Times New Roman', Times, serif;
            font-size: 14pt;
            line-height: 1.5;
          }
          @page {
            size: 21.0cm 29.7cm;
            margin: 2.0cm 1.5cm 2.0cm 3.0cm;
            mso-page-orientation: portrait;
          }
          p {
            margin: 0 0 6pt 0;
            text-align: justify;
          }
        </style>
      </head>
      <body>
        ${bodyHtml}
      </body>
      </html>
    `;

    const blob = new Blob(['\ufeff' + header], {
      type: 'application/msword;charset=utf-8'
    });
    
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    
    let filename = "tai_lieu_dinh_dang.doc";
    if (docFormat === 'administrative') {
      filename = "van_ban_hanh_chinh.doc";
    } else if (docFormat === 'party') {
      filename = "van_ban_dang_05.doc";
    }
    
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // --- Replacement Rules Handlers ---
  const handleAddOrUpdateRule = () => {
    if (!findText.trim()) return;
    if (editingRuleId) {
      setReplacementRules(rules => rules.map(r => r.id === editingRuleId ? { ...r, find: findText, replace: replaceText } : r));
      setEditingRuleId(null);
    } else {
      const newRule: ReplacementRule = { id: Date.now().toString(), find: findText, replace: replaceText };
      setReplacementRules(rules => [...rules, newRule]);
    }
    setFindText('');
    setReplaceText('');
  };
  const handleStartEditRule = (rule: ReplacementRule) => {
    setEditingRuleId(rule.id);
    setFindText(rule.find);
    setReplaceText(rule.replace);
  };
  const handleDeleteRule = (id: string) => setReplacementRules(rules => rules.filter(r => r.id !== id));
  const handleSaveRules = () => {
    try {
      localStorage.setItem('replacementRules', JSON.stringify(replacementRules));
      setRulesSaved(true);
      setTimeout(() => setRulesSaved(false), 2000);
    } catch (e) {
      setError("Không thể lưu các quy tắc tùy chỉnh.");
    }
  };
  
  // --- Custom Templates Handlers ---
  const handleAddOrUpdateTemplate = () => {
    if (!templateName.trim() || !templatePrompt.trim()) return;
    if (editingTemplateId) {
        setCustomTemplates(tmpls => tmpls.map(t => t.id === editingTemplateId ? { ...t, name: templateName, prompt: templatePrompt } : t));
        setEditingTemplateId(null);
    } else {
        const newTemplate: CustomTemplate = { id: Date.now().toString(), name: templateName, prompt: templatePrompt };
        setCustomTemplates(tmpls => [...tmpls, newTemplate]);
    }
    setTemplateName('');
    setTemplatePrompt('');
  };
  const handleStartEditTemplate = (template: CustomTemplate) => {
    setEditingTemplateId(template.id);
    setTemplateName(template.name);
    setTemplatePrompt(template.prompt);
  };
  const handleDeleteTemplate = (id: string) => setCustomTemplates(tmpls => tmpls.filter(t => t.id !== id));
  const handleSaveTemplates = () => {
    try {
      localStorage.setItem('customTemplates', JSON.stringify(customTemplates));
      setTemplatesSaved(true);
      setTimeout(() => setTemplatesSaved(false), 2000);
    } catch (e) {
      setError("Không thể lưu các mẫu tùy chỉnh.");
    }
  };

  const handleReplay = async () => {
    if (isReplaying || audioBuffer.length === 0) return;
    
    setIsReplaying(true);
    let audioContext: AudioContext | null = null;
    try {
        const totalLength = audioBuffer.reduce((acc, val) => acc + val.length, 0);
        const concatenated = new Float32Array(totalLength);
        let offset = 0;
        for (const chunk of audioBuffer) {
            concatenated.set(chunk, offset);
            offset += chunk.length;
        }

        const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        audioContext = new AudioContext({ sampleRate: SAMPLE_RATE });

        const buffer = audioContext.createBuffer(1, concatenated.length, SAMPLE_RATE);
        buffer.copyToChannel(concatenated, 0);

        const source = audioContext.createBufferSource();
        source.buffer = buffer;
        source.connect(audioContext.destination);
        
        source.onended = () => {
            setIsReplaying(false);
            if (audioContext && audioContext.state !== 'closed') {
                audioContext.close();
            }
        };
        
        source.start(0);

    } catch (e) {
        console.error("Error replaying audio:", e);
        setError("Không thể phát lại âm thanh.");
        setIsReplaying(false);
         if (audioContext && audioContext.state !== 'closed') {
            audioContext.close();
        }
    }
  };

  const renderHelpModal = () => (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
      <div className="bg-gray-800 border border-gray-700 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 relative">
        <button onClick={() => setIsHelpModalOpen(false)} className="absolute top-4 right-4 text-gray-400 hover:text-white transition-colors">
            <XMarkIcon className="w-7 h-7" />
        </button>
        <h2 className="text-2xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-teal-300 mb-4">Hướng Dẫn Sử Dụng</h2>
        <div className="text-gray-300 space-y-4 text-sm sm:text-base">
            <p>Chào mừng bạn đến với Trợ lý Cuộc họp AI! Công cụ này giúp bạn ghi âm, phiên âm và tạo tài liệu chuyên nghiệp một cách nhanh chóng.</p>
            
            <h3 className="text-lg font-semibold text-teal-300 pt-2 border-t border-gray-700">Quy trình 3 bước đơn giản:</h3>
            
            <div>
                <h4 className="font-semibold text-gray-200">Bước 1: Bắt đầu (Cung cấp nội dung)</h4>
                <ul className="list-disc list-inside space-y-1 mt-1 pl-2 text-gray-400">
                    <li><strong className="text-gray-300">Ghi âm trực tiếp:</strong> Nhấn nút <strong className="text-blue-400">Micro</strong> lớn để bắt đầu/dừng ghi. Hãy cho phép trình duyệt truy cập micro của bạn.</li>
                    <li><strong className="text-gray-300">Tải tệp âm thanh:</strong> Nhấn nút <strong className="text-teal-400">"Tải tệp"</strong> để xử lý một file ghi âm có sẵn.</li>
                </ul>
            </div>

            <div>
                <h4 className="font-semibold text-gray-200">Bước 2: Nội dung & Chỉnh sửa</h4>
                <ul className="list-disc list-inside space-y-1 mt-1 pl-2 text-gray-400">
                    <li>Khi ghi âm, nội dung phiên âm sẽ xuất hiện trực tiếp.</li>
                    <li>Sau khi xong, bạn có thể chỉnh sửa lại văn bản.</li>
                    <li><strong className="text-yellow-400">Mẹo:</strong> AI sẽ đặt những từ không chắc chắn vào trong <code className="bg-gray-900 text-yellow-300 px-1 rounded-sm">[[ngoặc vuông kép]]</code>. Hãy kiểm tra kỹ những phần này!</li>
                    <li>Nhấn <strong className="text-gray-300">"Nghe lại"</strong> để đối chiếu bản ghi với âm thanh gốc.</li>
                </ul>
            </div>

            <div>
                <h4 className="font-semibold text-gray-200">Bước 3: Tạo tài liệu</h4>
                <ul className="list-disc list-inside space-y-1 mt-1 pl-2 text-gray-400">
                    <li>Chọn một định dạng có sẵn (Thông báo kết luận, Biên bản, v.v.).</li>
                    <li>AI sẽ tạo tài liệu trong mục "Kết quả". Dùng nút <strong className="text-gray-300">Sao chép</strong> để lấy nội dung.</li>
                </ul>
            </div>

            <h3 className="text-lg font-semibold text-teal-300 pt-2 border-t border-gray-700">Tính năng nâng cao:</h3>

             <div>
                <h4 className="font-semibold text-gray-200">Tùy chỉnh nội dung (Thay thế từ)</h4>
                <p className="mt-1 text-gray-400">Tự động sửa các từ viết tắt hoặc lỗi phiên âm phổ biến. Thêm quy tắc và nhấn <strong className="text-teal-400">Lưu</strong>. Các quy tắc sẽ được tự động áp dụng cho bản ghi ở Bước 2.</p>
            </div>
            
             <div>
                <h4 className="font-semibold text-gray-200">Quản lý mẫu tài liệu</h4>
                 <p className="mt-1 text-gray-400">Tạo các định dạng tài liệu của riêng bạn. Khi tạo mẫu, hãy sử dụng biến <code className="bg-gray-900 text-teal-300 px-1.5 py-0.5 rounded-sm">{`{{TRANSCRIPTION}}`}</code> để chỉ định vị trí chèn nội dung phiên âm. Đừng quên nhấn <strong className="text-teal-400">Lưu các mẫu</strong> nhé!</p>
            </div>

            <div className="text-center pt-4">
                <button onClick={() => setIsHelpModalOpen(false)} className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-6 rounded-lg transition-colors">
                    Đã hiểu
                </button>
            </div>
        </div>
      </div>
    </div>
  );

  const renderExportModal = () => (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div className="bg-gray-800 border border-gray-700 rounded-2xl shadow-2xl max-w-xl w-full p-6 relative">
        <button onClick={() => setIsExportModalOpen(false)} className="absolute top-4 right-4 text-gray-400 hover:text-white transition-colors">
            <XMarkIcon className="w-7 h-7" />
        </button>
        <h2 className="text-xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-teal-300 mb-2 flex items-center">
            <PdfIcon className="w-6 h-6 mr-2 text-blue-400" />
            In & Xuất bản PDF (Chuẩn A4)
        </h2>
        <p className="text-gray-300 text-sm mb-5 leading-relaxed">
            Để tạo file PDF sắc nét, giữ nguyên định dạng 2 cột tiêu đề và lề chuẩn Nhà nước, vui lòng chọn phương thức phù hợp bên dưới:
        </p>
        
        <div className="space-y-4">
            {/* Phương án 1: Tải file HTML A4 */}
            <div className="bg-gradient-to-r from-blue-900/40 to-teal-900/40 p-4 rounded-xl border border-blue-500/30 flex flex-col justify-between">
                <div>
                    <div className="flex items-center justify-between mb-1">
                        <h3 className="font-bold text-blue-300 text-sm sm:text-base flex items-center">
                            1. Tải file HTML in ấn chuẩn A4
                        </h3>
                        <span className="bg-teal-500/20 text-teal-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-teal-500/30">Khuyên dùng (Độ chuẩn xác 100%)</span>
                    </div>
                    <p className="text-xs text-gray-400 leading-relaxed mb-3">
                        Tải tệp HTML đã định dạng sẵn lề chuẩn quy định (Nghị định 30 hoặc Hướng dẫn 05: Lề trái 30mm, lề phải 15mm, Times New Roman 14pt). Chỉ cần click đúp mở tệp này bằng trình duyệt bất kỳ (Chrome, Safari, Edge...) rồi bấm <kbd className="bg-gray-900 px-1 rounded text-gray-300">Ctrl + P</kbd> (hoặc <kbd className="bg-gray-900 px-1 rounded text-gray-300">Cmd + P</kbd>) để <strong>Lưu thành PDF</strong>.
                    </p>
                </div>
                <button 
                    onClick={() => {
                        handleDownloadPrintableHTML();
                        setIsExportModalOpen(false);
                    }} 
                    className="w-full bg-teal-600 hover:bg-teal-500 text-white font-semibold py-2 px-4 rounded-lg text-sm transition-colors flex items-center justify-center gap-2 shadow-lg"
                >
                    Tải file HTML chuẩn A4 về máy
                </button>
            </div>

            {/* Phương án 2: Tải Word */}
            <div className="bg-gray-750 p-4 rounded-xl border border-gray-700 flex flex-col justify-between">
                <div>
                    <h3 className="font-bold text-gray-200 text-sm sm:text-base mb-1">
                        2. Tải tệp Word (.doc) tương thích cao
                    </h3>
                    <p className="text-xs text-gray-400 leading-relaxed mb-3">
                        Tải tệp định dạng tài liệu Word để bạn có thể mở trong Microsoft Word hoặc Google Docs, tự do chỉnh sửa thêm nội dung và định dạng lề lối trước khi lưu thành PDF từ Word.
                    </p>
                </div>
                <button 
                    onClick={() => {
                        handleExportWord();
                        setIsExportModalOpen(false);
                    }} 
                    className="w-full bg-gray-700 hover:bg-gray-600 text-white font-semibold py-2 px-4 rounded-lg text-sm transition-colors flex items-center justify-center gap-2"
                >
                    Tải tệp tài liệu Word (.doc)
                </button>
            </div>

            {/* Phương án 3: In trực tiếp */}
            <div className="bg-gray-750 p-4 rounded-xl border border-gray-700/50 flex flex-col justify-between opacity-85">
                <div>
                    <h3 className="font-bold text-gray-300 text-sm sm:text-base mb-1">
                        3. In trực tiếp bằng Trình duyệt
                    </h3>
                    <p className="text-xs text-gray-400 leading-relaxed mb-3">
                        Thử gọi lệnh in trực tiếp của trình duyệt ngay tại cửa sổ xem thử này. <em>Lưu ý: Có thể không phản hồi hoặc bị lỗi nếu trình duyệt chặn hộp thoại in (print dialog) của iFrame bên trong AI Studio.</em>
                    </p>
                </div>
                <button 
                    onClick={() => {
                        triggerDirectPrint();
                        setIsExportModalOpen(false);
                    }} 
                    className="w-full bg-gray-700/50 hover:bg-gray-700 text-gray-300 font-semibold py-2 px-4 rounded-lg text-sm transition-colors flex items-center justify-center gap-2 border border-gray-600/30"
                >
                    Thử gọi lệnh In trực tiếp
                </button>
            </div>
        </div>

        <div className="text-center mt-5 pt-3 border-t border-gray-700">
            <button onClick={() => setIsExportModalOpen(false)} className="bg-gray-900 hover:bg-gray-800 text-gray-300 hover:text-white font-medium py-1.5 px-6 rounded-lg text-sm transition-colors">
                Đóng lại
            </button>
        </div>
      </div>
    </div>
  );

  const isBusy = isRecording || isLoadingFile || isFormatting;
  const showTranscriptionSection = isRecording || isLoadingFile || isFormatting || !!finalTranscription;
  const showGenerationSection = !!editableTranscription && !isBusy;
  const showResult = isLoading || !!generatedContent;
  const showError = !!error;


  const renderContent = () => {
    switch (authState) {
      case 'UNAUTHENTICATED':
      case 'UNAUTHORIZED':
        return (
            <div className="flex flex-col items-center justify-center h-full">
                <div className="text-center bg-gray-800/50 p-8 rounded-xl border border-gray-700 shadow-2xl max-w-md w-full">
                    <h1 className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-teal-300 mb-4">
                        Trợ lý cuộc họp AI
                    </h1>
                    <p className="text-gray-400 mb-6">
                        Vui lòng đăng nhập bằng tài khoản Google của bạn để tiếp tục.
                    </p>
                    <button
                        onClick={handleLogin}
                        className="w-full flex items-center justify-center bg-white hover:bg-gray-200 text-gray-800 font-bold py-3 px-6 rounded-lg transition-all duration-300 ease-in-out focus:outline-none focus:ring-4 focus:ring-blue-500 focus:ring-opacity-50 shadow-lg"
                    >
                        <GoogleIcon className="w-6 h-6 mr-3" />
                        Đăng nhập với Google
                    </button>
                    {authError && <p className="text-red-400 mt-4">{authError}</p>}
                </div>
            </div>
        );
      
      case 'AUTHENTICATING':
        return (
            <div className="flex flex-col items-center justify-center h-full">
                <LoadingSpinnerIcon className="w-12 h-12 animate-spin text-blue-400" />
                <p className="mt-4 text-lg text-gray-400">Đang kiểm tra thông tin đăng nhập...</p>
            </div>
        );

      case 'AUTHORIZED':
        return (
            <>
                {isHelpModalOpen && renderHelpModal()}
                {isExportModalOpen && renderExportModal()}
                <header className="text-center mb-6 relative">
                    <h1 className="text-3xl sm:text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-400 to-teal-300">
                        Trợ lý cuộc họp AI
                    </h1>
                    <p className="text-gray-400 mt-2">Ghi âm, tải lên, và tạo tài liệu một cách thông minh.</p>
                     <button 
                        onClick={() => setIsHelpModalOpen(true)} 
                        className="absolute top-0 right-0 p-2 text-gray-400 hover:text-blue-300 transition-colors"
                        aria-label="Hướng dẫn sử dụng"
                        title="Hướng dẫn sử dụng"
                    >
                        <QuestionMarkCircleIcon className="w-6 h-6" />
                    </button>
                </header>

                <main>
                    <div className="bg-gray-800/50 rounded-xl shadow-lg border border-gray-700 mb-3">
                        <button
                            onClick={() => setIsRulesExpanded(!isRulesExpanded)}
                            className="w-full flex justify-between items-center p-3 text-left font-semibold"
                        >
                            <span className="flex items-center">
                                <Cog6ToothIcon className="w-5 h-5 mr-2 text-teal-400" />
                                Tùy chỉnh nội dung (Thay thế từ)
                            </span>
                            {isRulesExpanded ? <ChevronUpIcon className="w-5 h-5" /> : <ChevronDownIcon className="w-5 h-5" />}
                        </button>
                        {isRulesExpanded && (
                            <div className="p-3 border-t border-gray-700 space-y-3">
                                {/* Rule editing form */}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                    <input type="text" value={findText} onChange={(e) => setFindText(e.target.value)} placeholder="Tìm..." className="bg-gray-900 border border-gray-600 rounded-md p-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none" />
                                    <input type="text" value={replaceText} onChange={(e) => setReplaceText(e.target.value)} placeholder="Thay thế bằng..." className="bg-gray-900 border border-gray-600 rounded-md p-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none" />
                                    <button onClick={handleAddOrUpdateRule} className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-3 rounded-md transition duration-200 text-sm">{editingRuleId ? 'Cập nhật' : 'Thêm'}</button>
                                </div>
                                {/* Rules list */}
                                <div className="space-y-2 max-h-32 overflow-y-auto pr-2">
                                    {replacementRules.map(rule => (
                                        <div key={rule.id} className="flex items-center justify-between bg-gray-700 p-2 rounded-md text-sm">
                                            <div className="flex-1 truncate"><span className="text-blue-300">{rule.find}</span><span className="text-gray-400 mx-2">→</span><span className="text-teal-300">{rule.replace}</span></div>
                                            <div className="flex items-center">
                                                <button onClick={() => handleStartEditRule(rule)} className="p-1 hover:text-yellow-400"><PencilIcon className="w-4 h-4" /></button>
                                                <button onClick={() => handleDeleteRule(rule.id)} className="p-1 hover:text-red-400"><TrashIcon className="w-4 h-4" /></button>
                                            </div>
                                        </div>
                                    ))}
                                    {replacementRules.length === 0 && <p className="text-gray-500 text-center text-sm py-2">Chưa có quy tắc nào.</p>}
                                </div>
                                <div className="flex justify-end items-center mt-3">
                                    {rulesSaved && <span className="text-green-400 text-xs mr-3 transition-opacity duration-300">Đã lưu!</span>}
                                    <button onClick={handleSaveRules} className="flex items-center bg-teal-600 hover:bg-teal-700 text-white font-bold py-1.5 px-3 rounded-md transition duration-200 text-sm"><ArchiveBoxIcon className="w-4 h-4 mr-1.5" />Lưu</button>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="bg-gray-800/50 rounded-xl shadow-lg border border-gray-700 mb-6">
                        <button onClick={() => setIsTemplatesExpanded(!isTemplatesExpanded)} className="w-full flex justify-between items-center p-3 text-left font-semibold">
                            <span className="flex items-center"><BookOpenIcon className="w-5 h-5 mr-2 text-blue-400" />Quản lý mẫu tài liệu</span>
                            {isTemplatesExpanded ? <ChevronUpIcon className="w-5 h-5" /> : <ChevronDownIcon className="w-5 h-5" />}
                        </button>
                        {isTemplatesExpanded && (
                            <div className="p-3 border-t border-gray-700 space-y-4">
                                <div className="space-y-2">
                                     <input type="text" value={templateName} onChange={(e) => setTemplateName(e.target.value)} placeholder="Tên mẫu (ví dụ: Báo cáo tuần)" className="w-full bg-gray-900 border border-gray-600 rounded-md p-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none" />
                                     <textarea value={templatePrompt} onChange={(e) => setTemplatePrompt(e.target.value)} placeholder="Nội dung mẫu & yêu cầu cho AI. Sử dụng {{TRANSCRIPTION}} để chèn nội dung ghi âm." className="w-full bg-gray-900 border border-gray-600 rounded-md p-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none h-24 resize-y" />
                                     <button onClick={handleAddOrUpdateTemplate} className="w-full flex justify-center items-center bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-3 rounded-md transition duration-200 text-sm"><PlusIcon className="w-4 h-4 mr-1.5" />{editingTemplateId ? 'Cập nhật mẫu' : 'Thêm mẫu mới'}</button>
                                </div>
                                <div className="space-y-2 max-h-40 overflow-y-auto pr-2">
                                    {customTemplates.map(template => (
                                        <div key={template.id} className="flex items-center justify-between bg-gray-700 p-2 rounded-md text-sm">
                                            <div className="flex-1 truncate"><span className="font-semibold text-gray-200">{template.name}</span></div>
                                            <div className="flex items-center">
                                                <button onClick={() => handleStartEditTemplate(template)} className="p-1 hover:text-yellow-400"><PencilIcon className="w-4 h-4" /></button>
                                                <button onClick={() => handleDeleteTemplate(template.id)} className="p-1 hover:text-red-400"><TrashIcon className="w-4 h-4" /></button>
                                            </div>
                                        </div>
                                    ))}
                                    {customTemplates.length === 0 && <p className="text-gray-500 text-center text-sm py-2">Chưa có mẫu tùy chỉnh nào.</p>}
                                </div>
                                <div className="flex justify-end items-center mt-3">
                                    {templatesSaved && <span className="text-green-400 text-xs mr-3 transition-opacity duration-300">Đã lưu!</span>}
                                    <button onClick={handleSaveTemplates} className="flex items-center bg-teal-600 hover:bg-teal-700 text-white font-bold py-1.5 px-3 rounded-md transition duration-200 text-sm"><ArchiveBoxIcon className="w-4 h-4 mr-1.5" />Lưu các mẫu</button>
                                </div>
                            </div>
                        )}
                    </div>
                    
                    <div className="space-y-6">
                        {/* BƯỚC 1: BẮT ĐẦU */}
                        <section className="bg-gray-800/50 rounded-xl shadow-lg p-4 border border-gray-700">
                            <h2 className="text-xl font-semibold text-gray-200 flex items-center mb-3">
                               <span className="flex items-center justify-center w-6 h-6 mr-3 text-sm font-bold text-white bg-blue-600 rounded-full">1</span>
                                Bắt đầu
                            </h2>
                            <div className="flex flex-col items-center space-y-3">
                                <div className="flex items-center space-x-4">
                                    <button onClick={handleToggleRecording} disabled={isLoadingFile || isFormatting} className={`flex items-center justify-center w-20 h-20 rounded-full transition-all duration-300 ease-in-out focus:outline-none focus:ring-4 focus:ring-opacity-50 disabled:bg-gray-600 disabled:cursor-not-allowed disabled:shadow-none ${isRecording ? 'bg-red-600 hover:bg-red-700 focus:ring-red-500 shadow-lg shadow-red-500/30 animate-pulse' : 'bg-blue-600 hover:bg-blue-700 focus:ring-blue-500 shadow-lg shadow-blue-500/30'}`}>
                                        {isRecording ? <StopIcon className="w-8 h-8 text-white" /> : <MicrophoneIcon className="w-8 h-8 text-white" />}
                                    </button>
                                    <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="audio/*" className="hidden" />
                                    <button onClick={handleUploadClick} disabled={isRecording || isFormatting} className="flex flex-col items-center justify-center bg-gray-700 hover:bg-gray-600 text-white font-bold p-2 rounded-lg transition-all duration-300 ease-in-out focus:outline-none focus:ring-4 focus:ring-teal-500 focus:ring-opacity-50 shadow-lg hover:shadow-teal-500/30 disabled:bg-gray-600 disabled:cursor-not-allowed disabled:shadow-none">
                                        <UploadIcon className="w-7 h-7 mb-1" />
                                        <span className="text-xs">Tải tệp</span>
                                    </button>
                                </div>
                                <p className="text-sm text-gray-500 h-5">{isRecording ? 'Đang ghi âm...' : isLoadingFile ? 'Đang xử lý tệp...' : isFormatting ? 'Đang định dạng bản ghi...' : ''}</p>
                            </div>
                        </section>

                         <div className={`transition-all duration-300 ease-in-out ${showError ? 'opacity-100 max-h-20' : 'opacity-0 max-h-0 overflow-hidden'}`}>
                             <div className="bg-red-900/50 border border-red-700 text-red-300 px-4 py-2 rounded-lg text-center text-sm">{error}</div>
                        </div>

                        {/* BƯỚC 2: NỘI DUNG */}
                        <div className={`transition-all duration-500 ease-in-out ${showTranscriptionSection ? 'opacity-100 max-h-[500px]' : 'opacity-0 max-h-0 overflow-hidden'}`}>
                            <section className="bg-gray-800/50 rounded-xl shadow-lg p-4 border border-gray-700 space-y-3">
                                <h2 className="text-xl font-semibold text-gray-200 flex items-center">
                                    <span className="flex items-center justify-center w-6 h-6 mr-3 text-sm font-bold text-white bg-blue-600 rounded-full">2</span>
                                    Nội dung & Chỉnh sửa
                                </h2>
                                <div className="flex justify-between items-center">
                                    <h3 className="text-base font-semibold flex items-center text-gray-300">
                                        <DocumentTextIcon className="w-5 h-5 mr-2 text-blue-400" />
                                        {finalTranscription && !isBusy ? "Nội dung (có thể sửa)" : "Bản ghi trực tiếp"}
                                    </h3>
                                    {finalTranscription && !isBusy && audioBuffer.length > 0 && (
                                        <button onClick={handleReplay} disabled={isReplaying} className="flex items-center bg-gray-700 hover:bg-gray-600 text-gray-300 px-2 py-1 rounded-lg transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed text-xs" title={`Nghe lại ${REWIND_SECONDS} giây cuối`}>
                                            <ArrowUTurnLeftIcon className="w-4 h-4 mr-1" />
                                            <span>{isReplaying ? 'Đang phát...' : `Nghe lại`}</span>
                                        </button>
                                    )}
                                </div>

                                {isDetectingLanguage && (
                                    <div className="flex items-center space-x-2 bg-blue-900/20 border border-blue-700/40 p-2.5 rounded-lg text-xs text-blue-300 animate-pulse">
                                        <LoadingSpinnerIcon className="w-4 h-4 animate-spin text-blue-400" />
                                        <span>AI đang tự động phân tích ngôn ngữ và phương ngữ của giọng nói...</span>
                                    </div>
                                )}

                                {!isDetectingLanguage && detectedInfo && (
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 bg-teal-950/30 border border-teal-800/40 p-2.5 rounded-lg text-xs text-teal-200">
                                        <div className="flex items-center font-semibold text-teal-400">
                                            <SparklesIcon className="w-4 h-4 mr-1.5" />
                                            <span>Phân tích giọng nói:</span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 sm:ml-2">
                                            <span className="bg-teal-900/40 px-2 py-0.5 rounded border border-teal-700/30 text-teal-100">
                                                Ngôn ngữ: <strong className="text-white font-medium">{detectedInfo.language}</strong>
                                            </span>
                                            <span className="bg-teal-900/40 px-2 py-0.5 rounded border border-teal-700/30 text-teal-100">
                                                Giọng / Phương ngữ: <strong className="text-white font-medium">{detectedInfo.dialect}</strong>
                                            </span>
                                            <span className="bg-teal-900/40 px-2 py-0.5 rounded border border-teal-700/30 text-teal-100">
                                                Độ tin cậy: <span className={`font-bold ${detectedInfo.confidence === 'Cao' ? 'text-green-400' : 'text-yellow-400'}`}>{detectedInfo.confidence}</span>
                                            </span>
                                        </div>
                                    </div>
                                )}
                                {finalTranscription && !isBusy ? (
                                    <>
                                        <textarea value={editableTranscription} onChange={(e) => setEditableTranscription(e.target.value)} className="w-full bg-gray-900 rounded-lg p-3 text-sm text-gray-300 whitespace-pre-wrap overflow-y-auto h-28 border border-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 transition resize-y" placeholder="Chỉnh sửa bản ghi tại đây nếu cần..." />
                                        <p className="text-xs text-gray-500 text-center italic">Mẹo: Các từ không chắc chắn được đặt trong ngoặc [[ ]]. Hãy kiểm tra và chỉnh sửa lại.</p>
                                    </>
                                ) : (
                                    <div className="bg-gray-900 rounded-lg p-3 h-28 text-sm text-gray-300 whitespace-pre-wrap overflow-y-auto border border-gray-700">
                                        {!(isLoadingFile || isFormatting) && transcribedText}
                                        {isRecording && <span className="inline-block w-1.5 h-3 bg-blue-400 ml-1 animate-pulse"></span>}
                                        {(isLoadingFile || isFormatting) && (
                                            <div className="flex flex-col items-center justify-center h-full text-gray-400">
                                                <LoadingSpinnerIcon className="w-6 h-6 animate-spin text-teal-400" />
                                                <p className="mt-2 text-xs">
                                                    {isLoadingFile ? 'AI đang phân tích...' : 'AI đang định dạng bản ghi...'}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </section>
                        </div>
                        
                        {/* BƯỚC 3: TẠO TÀI LIỆU */}
                        <div className={`transition-all duration-500 ease-in-out ${showGenerationSection ? 'opacity-100 max-h-[1200px]' : 'opacity-0 max-h-0 overflow-hidden'}`}>
                            <section className="bg-gray-800/50 rounded-xl shadow-lg p-4 border border-gray-700 space-y-4">
                                 <h2 className="text-xl font-semibold text-gray-200 flex items-center">
                                    <span className="flex items-center justify-center w-6 h-6 mr-3 text-sm font-bold text-white bg-blue-600 rounded-full">3</span>
                                    Tạo tài liệu
                                </h2>

                                 <div className="bg-gray-900/60 p-3.5 rounded-xl border border-gray-700/60 space-y-2.5">
                                     <div className="flex items-center justify-between">
                                         <h3 className="text-xs sm:text-sm font-semibold flex items-center text-gray-300">
                                             <SparklesIcon className="w-4 h-4 mr-1.5 text-blue-400" />
                                             Thể thức văn bản áp dụng:
                                         </h3>
                                         <span className="text-[9px] bg-blue-900/30 text-blue-300 border border-blue-800/40 px-2 py-0.5 rounded font-mono">Quy định hiện hành</span>
                                     </div>
                                     <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                         <button
                                             type="button"
                                             onClick={() => setDocFormat('default')}
                                             className={`px-3 py-2 rounded-lg text-xs font-medium border transition-all duration-200 text-center flex flex-col items-center justify-center gap-1 ${
                                                 docFormat === 'default'
                                                     ? 'bg-blue-600/20 border-blue-500 text-blue-300 shadow-md shadow-blue-500/10'
                                                     : 'bg-gray-850 border-gray-700 text-gray-400 hover:bg-gray-800 hover:text-gray-300'
                                             }`}
                                         >
                                             <span className="font-semibold text-xs text-white">Mặc định</span>
                                             <span className="text-[10px] opacity-80">Kịch bản thông thường</span>
                                         </button>
                                         <button
                                             type="button"
                                             onClick={() => setDocFormat('administrative')}
                                             className={`px-3 py-2 rounded-lg text-xs font-medium border transition-all duration-200 text-center flex flex-col items-center justify-center gap-1 ${
                                                 docFormat === 'administrative'
                                                     ? 'bg-teal-600/20 border-teal-500 text-teal-300 shadow-md shadow-teal-500/10'
                                                     : 'bg-gray-850 border-gray-700 text-gray-400 hover:bg-gray-800 hover:text-gray-300'
                                             }`}
                                         >
                                             <span className="font-semibold text-xs text-white">Hành chính Nhà nước</span>
                                             <span className="text-[10px] opacity-80">Nghị định 30/2020/NĐ-CP</span>
                                         </button>
                                         <button
                                             type="button"
                                             onClick={() => setDocFormat('party')}
                                             className={`px-3 py-2 rounded-lg text-xs font-medium border transition-all duration-200 text-center flex flex-col items-center justify-center gap-1 ${
                                                 docFormat === 'party'
                                                     ? 'bg-red-600/20 border-red-500 text-red-300 shadow-md shadow-red-500/10'
                                                     : 'bg-gray-850 border-gray-700 text-gray-400 hover:bg-gray-800 hover:text-gray-300'
                                             }`}
                                         >
                                             <span className="font-semibold text-xs text-white">Văn bản Đảng</span>
                                             <span className="text-[10px] opacity-80">HD 05-HD/VPTW (2026)</span>
                                         </button>
                                     </div>
                                 </div>

                                <h3 className="text-base font-semibold flex items-center text-gray-300">
                                    <SparklesIcon className="w-5 h-5 mr-2 text-teal-300" />
                                    Chọn định dạng
                                </h3>
                                <div className="grid grid-cols-2 gap-2">
                                    {DOCUMENT_TYPES.map((docType) => (
                                    <button key={docType.type} onClick={() => handleTransform(TRANSFORMATION_PROMPTS[docType.type])} disabled={isLoading} className="bg-gray-700 hover:bg-gray-600 disabled:bg-gray-800 disabled:cursor-not-allowed text-white font-medium py-2 px-3 rounded-lg transition duration-200 flex items-center justify-center text-sm">
                                        {React.cloneElement(docType.icon, { className: "w-4 h-4" })}
                                        <span className="ml-1.5">{docType.label}</span>
                                    </button>
                                    ))}
                                </div>
                                {customTemplates.length > 0 && (
                                    <>
                                        <h3 className="text-base font-semibold flex items-center text-gray-300 pt-2 border-t border-gray-700/50">
                                            <BookmarkSquareIcon className="w-5 h-5 mr-2 text-blue-300" />
                                            Mẫu của bạn
                                        </h3>
                                        <div className="grid grid-cols-2 gap-2">
                                            {customTemplates.map((template) => (
                                                <button key={template.id} onClick={() => handleTransform(template.prompt)} disabled={isLoading} className="bg-gray-700/70 hover:bg-gray-600 disabled:bg-gray-800 disabled:cursor-not-allowed text-white font-medium py-2 px-3 rounded-lg transition duration-200 flex items-center justify-center text-sm text-left">
                                                   <span className="truncate">{template.name}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </>
                                )}
                                
                                <div className={`transition-all duration-500 ease-in-out ${showResult ? 'opacity-100 max-h-[800px] mt-4' : 'opacity-0 max-h-0 mt-0 overflow-hidden'}`}>
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                                        <h3 className="text-base font-semibold text-gray-300">Kết quả tài liệu đã định dạng</h3>
                                        {!isLoading && generatedContent && (
                                            <div className="flex flex-wrap items-center gap-2">
                                                <button
                                                    onClick={handleCopy}
                                                    className="flex items-center gap-1 bg-gray-700 hover:bg-gray-600 text-gray-200 hover:text-white px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 border border-gray-600/50"
                                                >
                                                    <ClipboardIcon className={`w-3.5 h-3.5 ${copied ? 'text-green-400' : 'text-gray-300'}`} />
                                                    <span>{copied ? 'Đã sao chép!' : 'Sao chép'}</span>
                                                </button>
                                                <button
                                                    onClick={handleExportPDF}
                                                    className="flex items-center gap-1 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 hover:text-blue-200 px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 border border-blue-500/30"
                                                >
                                                    <PdfIcon className="w-3.5 h-3.5 text-blue-400" />
                                                    <span>Xuất PDF / In</span>
                                                </button>
                                                <button
                                                    onClick={handleExportWord}
                                                    className="flex items-center gap-1 bg-teal-600/20 hover:bg-teal-600/30 text-teal-300 hover:text-teal-200 px-2.5 py-1.5 rounded-lg text-xs font-medium transition duration-150 border border-teal-500/30"
                                                >
                                                    <DocumentTextIcon className="w-3.5 h-3.5 text-teal-400" />
                                                    <span>Tải Word (.doc)</span>
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                    {isLoading ? (
                                        <div className="flex flex-col items-center justify-center min-h-[150px] text-gray-400 bg-gray-900 rounded-lg border border-gray-700">
                                            <LoadingSpinnerIcon className="w-8 h-8 animate-spin text-blue-400" />
                                            <p className="mt-3 text-sm">AI đang xử lý...</p>
                                        </div>
                                    ) : (
                                        <div className="relative">
                                            {(() => {
                                                const parsed = parseDocumentTags(generatedContent);
                                                if (parsed && docFormat !== 'default') {
                                                    return (
                                                        <div className="bg-white text-gray-950 border border-gray-300 rounded-lg p-6 sm:p-10 font-serif shadow-inner max-h-[500px] overflow-y-auto leading-relaxed select-text" style={{ fontFamily: '"Times New Roman", Times, serif' }}>
                                                            {/* Header 2 cột */}
                                                            <div className="grid grid-cols-2 gap-4 mb-6 text-center text-xs sm:text-sm">
                                                                <div className="flex flex-col items-center justify-start leading-tight">
                                                                    {parsed.headerLeft.split('\n').map((line, idx, arr) => (
                                                                        <span key={idx} className={`${idx === 1 ? "font-bold uppercase" : ""} ${line.includes('---') ? "text-gray-400 font-light" : ""}`}>{line}</span>
                                                                    ))}
                                                                </div>
                                                                <div className="flex flex-col items-center justify-start leading-tight">
                                                                    {parsed.headerRight.split('\n').map((line, idx, arr) => (
                                                                        <span key={idx} className={`${idx === 0 ? "font-bold uppercase" : idx === 1 ? "font-bold" : "italic text-xs mt-1"} ${line.includes('---') ? "text-gray-400 font-light" : ""}`}>{line}</span>
                                                                    ))}
                                                                </div>
                                                            </div>

                                                            {/* Tiêu đề & Trích yếu */}
                                                            <div className="text-center mb-6">
                                                                <h4 className="text-base sm:text-lg font-bold uppercase">{parsed.title.split('\n')[0]}</h4>
                                                                {parsed.title.split('\n').slice(1).map((line, idx) => (
                                                                    <p key={idx} className="font-bold text-xs sm:text-sm italic mt-1">{line}</p>
                                                                ))}
                                                                <div className="w-24 h-[1px] bg-gray-400 mx-auto mt-2"></div>
                                                            </div>

                                                            {/* Nội dung */}
                                                            <div className="text-sm sm:text-base text-justify whitespace-pre-wrap leading-relaxed mb-8">
                                                                {parsed.content}
                                                            </div>

                                                            {/* Footer 2 cột */}
                                                            <div className="grid grid-cols-2 gap-4 text-xs sm:text-sm mt-6">
                                                                <div className="text-left leading-normal">
                                                                    {parsed.footerLeft.split('\n').map((line, idx) => (
                                                                        <p key={idx} className={idx === 0 ? "font-bold italic" : "pl-3 text-xs"}>{line}</p>
                                                                    ))}
                                                                </div>
                                                                <div className="text-center flex flex-col items-center justify-start leading-normal">
                                                                    {parsed.footerRight.split('\n').map((line, idx, arr) => (
                                                                        <span key={idx} className={idx === 0 ? "font-bold uppercase" : idx === arr.length - 1 ? "font-bold mt-12 block" : "italic text-xs"}>{line}</span>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                }
                                                return (
                                                    <div 
                                                        className={`bg-gray-950 rounded-lg p-4 text-sm text-gray-200 whitespace-pre-wrap border border-gray-700 max-h-[350px] overflow-y-auto leading-relaxed ${
                                                            docFormat !== 'default' ? 'font-serif' : 'font-sans'
                                                        }`}
                                                        style={{ fontFamily: docFormat !== 'default' ? '"Times New Roman", Times, serif' : undefined }}
                                                    >
                                                        {generatedContent}
                                                    </div>
                                                );
                                            })()}
                                            {docFormat !== 'default' && (
                                                <p className="text-[11px] text-gray-500 mt-1.5 text-right italic">
                                                    Đang hiển thị dạng mô phỏng thể thức {docFormat === 'administrative' ? 'Hành chính Nhà nước (A4)' : 'văn bản Đảng (A4)'} chuẩn quy định.
                                                </p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </section>
                        </div>
                    </div>
                </main>
            </>
        );
      default:
        return null;
    }
  }

  return (
    <div className="h-full bg-gray-900 text-gray-100 flex flex-col p-4 overflow-y-auto">
      <div className="w-full max-w-4xl mx-auto">
        {renderContent()}
      </div>
    </div>
  );
}