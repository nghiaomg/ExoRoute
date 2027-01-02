import { LoaderCircle } from 'lucide-solid';
import { buttonClass } from '../../../components/ui/button-classes';
import { createProviderDeleteConfirmDialogStore, type ProviderDeleteConfirmDialogSolidProps } from './provider-delete-confirm-dialog.store';

export default function ProviderDeleteConfirmDialogSolid(props: ProviderDeleteConfirmDialogSolidProps) {
  const {
    dialog,
    setDialog,
    busy,
    confirm,
    close,
  } = createProviderDeleteConfirmDialogStore(props);

  return (
    <dialog ref={setDialog} class="modal" role="alertdialog" aria-labelledby="provider-detail-delete-title" onClick={(event) => { if (event.target === dialog()) close(); }} onCancel={(event) => { event.preventDefault(); close(); }}>
      <div class="modal-heading"><div><h2 id="provider-detail-delete-title">{props.tr('Delete provider?')}</h2><p>{props.tr('This removes {name} and its credentials. Combos referencing it will lose that target.', { name: props.getProvider()?.name ?? props.tr('this provider') })}</p></div></div>
      <div class="modal-actions"><button class={buttonClass()} type="button" disabled={busy()} onClick={close}>{props.tr('Cancel')}</button><button class={buttonClass('danger')} type="button" disabled={busy()} onClick={() => void confirm()}>{busy() ? <LoaderCircle size={14} class="animate-spin" /> : null}{busy() ? props.tr('Deleting…') : props.tr('Delete provider')}</button></div>
    </dialog>
  );
}
