import type { DataBundle, ImageItem } from '../../../shared/schemas';

type Props = {
  data: DataBundle;
  image: ImageItem;
  updateData: (fn: (d: DataBundle) => void) => void;
  save: () => Promise<void>;
};

/** Axis scoring UI disabled — layout is manual placements only. */
export function ImageAxisAiPanel(_props: Props) {
  return (
    <div className='card'>
      <h4>Axis scoring</h4>
      <p className='small muted'>
        Image axis scoring is disabled. Arrange images on the grid in the Images tab; placements are saved per
        presentation.
      </p>
    </div>
  );
}
