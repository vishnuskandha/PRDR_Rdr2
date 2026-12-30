import { useState, useCallback } from 'react';
import { parsePRDRFile } from '../utils/prdrParser';
import { convertJPEGtoPNG, createFileName, downloadFile } from '../utils/imageConverter';
import { createZipBlob } from '../utils/zipBuilder';

export function usePRDRConversion() {
    const [convertedImages, setConvertedImages] = useState([]);
    const [isConverting, setIsConverting] = useState(false);
    const [isZipping, setIsZipping] = useState(false);
    const [progress, setProgress] = useState({ total: 0, completed: 0, failed: 0, currentFile: '' });

    const handleFilesSelected = useCallback(async (files) => {
        setIsConverting(true);
        setProgress({ total: files.length, completed: 0, failed: 0, currentFile: '' });

        const newImages = [];

        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            setProgress(prev => ({ ...prev, currentFile: file.name }));

            try {
                const result = await parsePRDRFile(file);

                if (result.success) {
                    const pngBlob = await convertJPEGtoPNG(result.jpegBlob);
                    const timestamp = result.metadata || 'unknown';
                    const filename = createFileName(timestamp, file.name);
                    const previewUrl = URL.createObjectURL(pngBlob);

                    newImages.push({
                        id: `${Date.now()}-${i}`,
                        filename,
                        previewUrl,
                        blob: pngBlob,
                        pngBlob,
                        originalSize: file.size,
                        convertedSize: pngBlob.size,
                        pngSize: pngBlob.size,
                        metadata: result.metadata,
                        timestamp
                    });

                    setProgress(prev => ({ ...prev, completed: prev.completed + 1 }));
                } else {
                    setProgress(prev => ({ ...prev, failed: prev.failed + 1 }));
                }
            } catch (error) {
                console.error('Conversion error:', error);
                setProgress(prev => ({ ...prev, failed: prev.failed + 1 }));
            }
        }

        setConvertedImages(prev => [...prev, ...newImages]);
        setIsConverting(false);
    }, []);

    const handleDownloadAll = useCallback(async () => {
        if (convertedImages.length === 0 || isZipping) {
            return;
        }

        setIsZipping(true);
        try {
            const zipBlob = await createZipBlob(convertedImages);
            const dateStamp = new Date().toISOString().slice(0, 10);
            downloadFile(zipBlob, `RDR2-PRDR-Photos-${dateStamp}.zip`);
        } catch (error) {
            console.error('Failed to create ZIP archive:', error);
            alert('Failed to create ZIP archive. Please try again.');
        } finally {
            setIsZipping(false);
        }
    }, [convertedImages, isZipping]);

    const handleClear = useCallback(() => {
        convertedImages.forEach(img => URL.revokeObjectURL(img.previewUrl));
        setConvertedImages([]);
        setProgress({ total: 0, completed: 0, failed: 0, currentFile: '' });
    }, [convertedImages]);

    return {
        convertedImages,
        isConverting,
        isZipping,
        progress,
        handleFilesSelected,
        handleDownloadAll,
        handleClear
    };
}
