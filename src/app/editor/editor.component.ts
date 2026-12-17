import { Component, ViewChild, ElementRef, AfterViewInit, Input, NgZone, ViewEncapsulation, Output, EventEmitter,
         OnChanges, OnDestroy, SimpleChanges, inject } from '@angular/core';
import { history, historyKeymap } from '@codemirror/commands';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { editorSetup, languageOf, readOnlyEditor } from 'xle-grammar-explorer/editor';

const DEFAULT_TEST_SUITE = "{\n" +
  "A Swede won a Nobel prize.\n" +
  "Every Swede is a Scandinavian.  \n" +
  "====\n" +
  "A Scandinavian won a Nobel prize.\n" +
  ">>> 1\n" +
  "}\n" +
  "{\n" +
  "A dog appeared.\n" +
  "====\n" +
  "No dog appeared.\n" +
  ">>> -1\n" +
  "}\n" +
  "{\n" +
  "A dog appeared.\n" +
  "====\n" +
  "No cat appeared.\n" +
  ">>> 0\n" +
  "}\n" +
  "{\n" +
  "Vincent knows every boxer.\n" +
  "Butch is a boxer.\n" +
  "====\n" +
  "Vincent knows Butch.\n" +
  ">>> 1\n" +
  "}\n" +
  "\n" +
  "{\n" +
  "If Mia snorts, then Vincent smokes.\n" +
  "Vincent smokes.\n" +
  "====\n" +
  "Mia snorts.\n" +
  ">>> 0\n" +
  "}\n" +
  "\n" +
  "{\n" +
  "A woman loves every man.\n" +
  "Every boxer is a man.\n" +
  "====\n" +
  "A woman loves every boxer.\n" +
  ">>> 1\n" +
  "}\n" +
  "\n" +
  "{\n" +
  "All boxers are crazy.\n" +
  "Butch is a boxer.\n" +
  "====\n" +
  "Butch is crazy.\n" +
  ">>> 1\n" +
  "}\n" +
  "\n" +
  "{\n" +
  "All boxers are slow.\n" +
  "Butch is a boxer.\n" +
  "====\n" +
  "Butch is not slow.\n" +
  ">>> -1\n" +
  "}\n" +
  "\n" +
  "{\n" +
  "All boxers are slow.\n" +
  "Butch is a boxer.\n" +
  "====\n" +
  "Mia likes Butch.\n" +
  ">>> 0\n" +
  "}\n" +
  "\n" +
  "{\n" +
  "All boxers are crazy.\n" +
  "Butch is a boxer.\n" +
  "====\n" +
  "Butch is crazy.\n" +
  ">>> 1\n" +
  "}\n" +
  "\n" +
  "{\n" +
  "All boxers are crazy.\n" +
  "Butch is a boxer.\n" +
  "====\n" +
  "Butch loves Fabian.\n" +
  ">>> 0\n" +
  "}\n" +
  "\n" +
  "{\n" +
  "All boxers are slow.\n" +
  "Butch is a boxer.\n" +
  "====\n" +
  "Mia likes Butch.\n" +
  ">>> 0\n" +
  "}"

const LIGER_DEFAULT_RULES = "--replace(true);\n" +
  "\n" +
  "//Be equality axiom\n" +
  "#p PRED %p & strip(%p) == 'be' & #p PREDLINK #c s:: #s TYPE 'entity' ==>\n" +
  "#p AXIOM all(X,all(Y,all(Z,imp(and(be(X),and(arg1(X,Y),arg2(X,Z))),eq(Y,Z))))).\n"

const VAMPIRE_DEFAULT_AXIOMS = ""

/** A text editor in a view. Its set-up and highlighting are those of the grammar explorer
 *  (xle-grammar-explorer/editor), so a change to them is made there, for both. */
@Component({
    selector: 'app-editor',
    templateUrl: './editor.component.html',
    styleUrls: ['./editor.component.css'],
    encapsulation: ViewEncapsulation.None,
    standalone: false
})
export class EditorComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('host') host: ElementRef<HTMLElement>;

  @Input() id: string;
  /** A language of the shared editor, or anything else for plain text. */
  @Input() mode: string;
  @Input() showControls = true;
  @Input() initialContent: string | null = null;
  /** Shows the text, refuses edits. */
  @Input() readOnly = false;
  @Output() contentChange = new EventEmitter<string>();

  defaultWidth = '800px';
  defaultHeight = '300px';

  private readonly zone = inject(NgZone);
  private readonly language = new Compartment();
  private readonly editable = new Compartment();
  private view?: EditorView;

  filename: string; // to hold the input filename

  ngAfterViewInit() {
    // Outside the zone: the editor's own events and measuring are no reason to check the page.
    this.zone.runOutsideAngular(() => {
      this.view = new EditorView({ parent: this.host.nativeElement, state: this.stateOf('') });
    });
    const defaults: Record<string, string> =
      { liger: LIGER_DEFAULT_RULES, text: DEFAULT_TEST_SUITE, vampire: VAMPIRE_DEFAULT_AXIOMS };
    const initial = this.initialContent ?? defaults[this.mode];
    if (initial !== undefined) {
      this.updateContent(initial);
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['mode']) {
      this.view?.dispatch({ effects: this.language.reconfigure(languageOf(this.mode)) });
    }
    if (changes['readOnly']) {
      this.view?.dispatch({ effects: this.editable.reconfigure(readOnlyEditor(this.readOnly)) });
    }
  }

  ngOnDestroy(): void {
    this.view?.destroy();
  }

  /** Shows another text: scrolled to its start, and with nothing to undo. */
  updateContent(value: string): void {
    if (this.view) {
      const before = this.getContent();
      this.view.setState(this.stateOf(value ?? ''));
      if (this.getContent() !== before) this.announce();
    }
  }

  /** Re-measures the editor; needed after it was laid out while hidden (display: none). */
  refresh(): void {
    this.view?.requestMeasure();
  }

  public getContent(): string {
    return this.view?.state.doc.toString() ?? '';
  }

  private stateOf(text: string): EditorState {
    return EditorState.create({
      doc: text,
      extensions: [
        history(),
        keymap.of(historyKeymap),
        editorSetup(),
        this.language.of(languageOf(this.mode)),
        this.editable.of(readOnlyEditor(this.readOnly)),
        EditorView.updateListener.of(update => { if (update.docChanged) this.announce(); }),
      ],
    });
  }

  private announce(): void {
    const text = this.getContent();
    if (NgZone.isInAngularZone()) {
      this.contentChange.emit(text);
    } else {
      this.zone.run(() => this.contentChange.emit(text));
    }
  }

  private setSize(width: string, height: string): void {
    this.view!.dom.style.width = width;
    this.view!.dom.style.height = height;
  }

  resizeToDefault(): void {
    // On the analysis page (.fluid-boxes) the default is the stylesheet's: the column's width
    // at the shared editor height. Clearing the inline size (set by a drag or setSize) gets
    // it back; a fixed 800px would stop the editor following its column.
    if (this.host?.nativeElement.closest('.fluid-boxes')) {
      this.setSize('', '');
    } else {
      this.setSize(this.defaultWidth, this.defaultHeight);
    }
  }

  downloadFile(filename: string) {
    let content = this.getContent();
    let blob = new Blob([content], { type: 'text/plain' });
    let url = window.URL.createObjectURL(blob);

    // Create a link and programmatically click it:
    let link = document.createElement('a');
    link.href = url;
    link.download = filename || 'default.txt'; // If filename is not provided, use 'default.txt'
    link.click();

    // Remember to revoke the blob URL after a while to save memory:
    setTimeout(() => window.URL.revokeObjectURL(url), 10000);
  }
}
