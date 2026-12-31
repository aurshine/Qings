import { useLayoutEffect, useRef, useState } from 'react';
import type { ChatImageAttachment } from '../../global';
import { IMAGE_MIME_EXTENSIONS, IMAGE_MIME_TYPES, MAX_TURN_IMAGES, MAX_IMAGE_BYTES, MAX_TURN_IMAGE_BYTES, type AssetImageMime } from '../../../../shared/image-limits';
import { showError, showToast } from '../../utils/toastManager';

export function imageType(file: File): AssetImageMime | undefined {
  if (Object.hasOwn(IMAGE_MIME_EXTENSIONS, file.type)) return file.type as AssetImageMime;
  const extension = file.name.split('.').pop()?.toLowerCase();
  return IMAGE_MIME_TYPES.find(type => IMAGE_MIME_EXTENSIONS[type] === (extension === 'jpeg' ? 'jpg' : extension));
}

function readImage(file: File, mimeType: AssetImageMime): Promise<ChatImageAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`无法读取图片：${file.name}`));
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error(`无法读取图片：${file.name}`));
        return;
      }
      const dataUrl = reader.result.replace(/^data:[^;]*;/, `data:${mimeType};`);
      const id = globalThis.crypto.randomUUID();
      resolve({
        id,
        assetId: id,
        name: '',
        originalName: file.name || '图片',
        mimeType,
        dataUrl,
        size: file.size,
      });
    };
    reader.readAsDataURL(file);
  });
}

export function useChatImages(projectRef: string | null, draftResetKey?: number) {
  const [pendingImages, setPendingImages] = useState<ChatImageAttachment[]>([]);
  const [preview, setPreview] = useState<ChatImageAttachment>();
  const [isReadingImages, setIsReadingImages] = useState(false);
  const imageRead = useRef<object | null>(null);

  useLayoutEffect(() => {
    setIsReadingImages(false);
    setPreview(undefined);
    return () => { imageRead.current = null; };
  }, [draftResetKey, projectRef]);

  const selectImages = async (files: File[]) => {
    if (!files.length || imageRead.current) return;
    const remainingSlots = MAX_TURN_IMAGES - pendingImages.length;
    if (remainingSlots <= 0) {
      showToast('warning', `每条消息最多上传 ${MAX_TURN_IMAGES} 张图片`);
      return;
    }

    const currentBytes = pendingImages.reduce((total, image) => total + image.size, 0);
    const accepted: Array<{ file: File; mimeType: AssetImageMime }> = [];
    let acceptedBytes = currentBytes;
    let rejectedFormat = false;
    let rejectedSize = false;
    for (const file of files) {
      if (accepted.length >= remainingSlots) break;
      const mimeType = imageType(file);
      if (!mimeType) {
        rejectedFormat = true;
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES || acceptedBytes + file.size > MAX_TURN_IMAGE_BYTES) {
        rejectedSize = true;
        continue;
      }
      accepted.push({ file, mimeType });
      acceptedBytes += file.size;
    }
    if (files.length > remainingSlots) showToast('warning', `每条消息最多上传 ${MAX_TURN_IMAGES} 张图片`);
    if (rejectedFormat) showToast('warning', '仅支持 PNG、JPEG、WebP 和 GIF 图片');
    if (rejectedSize) showToast('warning', `单张图片不能超过 ${MAX_IMAGE_BYTES / 1024 ** 2} MB，且图片总大小不能超过 ${MAX_TURN_IMAGE_BYTES / 1024 ** 2} MB`);
    if (!accepted.length) return;

    const read = {};
    imageRead.current = read;
    setIsReadingImages(true);
    try {
      const loaded = await Promise.all(accepted.map(item => readImage(item.file, item.mimeType)));
      if (imageRead.current === read) setPendingImages(current => [...current, ...loaded]);
    } catch (error) {
      if (imageRead.current === read) showError('读取图片失败', error);
    } finally {
      if (imageRead.current === read) {
        imageRead.current = null;
        setIsReadingImages(false);
      }
    }
  };

  const removeImage = (id: string) => {
    setPendingImages(images => images.filter(image => image.id !== id));
  };

  return { pendingImages, setPendingImages, preview, setPreview, isReadingImages, selectImages, removeImage,
    reading: () => imageRead.current !== null };
}
