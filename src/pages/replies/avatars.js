// 会话中的头像与展示图片：显示，以及选图后存进联系人（data URL，随项目保存）。
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

export const selfAvatarOf = contact => contact.selfAvatarData || contact.selfAvatarFile;
export const targetAvatarOf = contact => contact.targetAvatarData || contact.targetAvatarFile;

export function createAvatars({ h, set, contacts, mediaUrl }) {
  /** file 可以是 data URL，也可以是导入时保存的 File；都没有时显示名字首字。 */
  const avatar = (file, name) => {
    const src = typeof file === 'string' ? file : file ? mediaUrl(file) : '';
    return h(
      'span',
      { className: 'rn-session-avatar' },
      src ? h('img', { src, alt: name + ' 头像' }) : Array.from(name || '?')[0]
    );
  };

  /** 把选中的图片存到联系人的 field 字段。 */
  const saveImage = (contactId, field, file, { failed, saved }) => {
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > MAX_IMAGE_BYTES) {
      set({ status: '请选择 12 MiB 以内的图片文件。' });
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => set({ status: failed });
    reader.onload = () => {
      if (typeof reader.result === 'string')
        contacts.update(contactId, contact => ({ ...contact, [field]: reader.result }), { status: saved });
    };
    reader.readAsDataURL(file);
  };

  /** 隐藏的图片选择框；选完清空，便于再次选择同一文件。 */
  const imageInput = ({ onFile, ...props }) =>
    h('input', {
      type: 'file',
      accept: 'image/*',
      ...props,
      onChange: e => {
        const file = e.target.files?.[0];
        e.target.value = '';
        onFile(file);
      }
    });

  return { avatar, saveImage, imageInput };
}
