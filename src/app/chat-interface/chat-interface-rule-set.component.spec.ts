import { ChatInterfaceComponent } from './chat-interface.component';
import { SyntaxSourceService } from '../syntax-source/syntax-source.service';

/**
 * Where the chat view gets its rule set: the shared LiGER workspace. The component is built
 * by hand rather than through TestBed: none of this needs a template, and the component's
 * ngAfterViewInit wants view children a TestBed fixture would have to stub out.
 */
describe('ChatInterfaceComponent, its rule set', () => {
  function build() {
    const documentBuilder = { newDocument: () => ({ id: 'doc', semanticType: 'lfgxdrt', sentences: [], sequences: [], elements: [] }) };
    const workspace = jasmine.createSpyObj('LigerWorkspaceService', ['ensureOpen']);
    const host = new ChatInterfaceComponent({ detectChanges: () => {} } as any, {} as any, documentBuilder as any, workspace,
      new SyntaxSourceService());
    return { host, workspace };
  }

  it('opens no rule set of its own: the grammar\'s config opens with the grammar', () => {
    const { host, workspace } = build();

    host.ngOnInit();

    // A disk default here could pair the store grammar with disk rules (GRAMMAR_STORE_PLAN.md
    // Stage 6); chat's grammar loader opens the grammar's config from its store copy.
    expect(workspace.ensureOpen).not.toHaveBeenCalled();
  });

});
