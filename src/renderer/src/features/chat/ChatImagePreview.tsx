import type { ChatImageAttachment } from '../../global'
import { Dialog } from '../../components/ui/Dialog'
import { Button } from '../../components/ui/controls'

export function ChatImagePreview({ image, onClose }: { image?: ChatImageAttachment; onClose: () => void }) {
  return (
    <Dialog open={!!image} title={image?.name || image?.originalName || '图片'} onClose={onClose}
      footer={<Button type="button" onClick={onClose}>关闭</Button>}>
      {image?.dataUrl ? <img className="mx-auto max-h-[65vh] max-w-full object-contain" src={image.dataUrl} alt={image.originalName} /> : '图片已不可用'}
    </Dialog>
  )
}
