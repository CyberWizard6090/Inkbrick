import { Component, type ErrorInfo, type ReactNode } from 'react';

import type { BaseBlock } from '@inkbrick/document';

import { useT } from '../hooks/useT';
import type { EditorErrorInfo } from '../ui/types';

interface Props {
  readonly block: BaseBlock;
  readonly onError?: (error: unknown, info: EditorErrorInfo) => void;
  readonly children: ReactNode;
}

interface State {
  readonly errored: boolean;
}

function Failed({ block }: { block: BaseBlock }) {
  const t = useT();

  return (
    <div
      className="block block-unknown block-failed"
      data-inkbrick-block="failed"
      role="note"
      contentEditable={false}
      data-block-id={block.id}
      data-failed-flavour={block.flavour}
    >
      <div className="block-unknown__message" data-inkbrick-part="message">
        {t('block.failed')} <code>{block.flavour}</code>
      </div>
    </div>
  );
}

/**
 * Ошибка в одном блоке (свой компонент бросил при отрисовке) не должна ронять весь редактор: вместо блока показывается
 * заглушка, остальной документ работает, данные блока остаются в документе. Когда блок изменили, отрисовка пробуется снова.
 */
export class BlockBoundary extends Component<Props, State> {
  state: State = { errored: false };

  /** Блок, на котором случилась ошибка: когда его правят (новый объект), отрисовка пробуется снова. */
  private failedBlock: BaseBlock | null = null;

  static getDerivedStateFromError(): State {
    return { errored: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    this.failedBlock = this.props.block;

    if (this.props.onError) {
      this.props.onError(error, { source: 'block', flavour: this.props.block.flavour });
    } else {
      console.error(
        `[@inkbrick/react] Block "${this.props.block.flavour}" failed to render`,
        error,
        info.componentStack,
      );
    }
  }

  componentDidUpdate() {
    if (this.state.errored && this.failedBlock !== this.props.block) {
      this.failedBlock = null;
      this.setState({ errored: false });
    }
  }

  render() {
    return this.state.errored ? <Failed block={this.props.block} /> : this.props.children;
  }
}
