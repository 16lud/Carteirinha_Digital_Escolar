import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Estudante } from './estudante';

describe('Estudante', () => {
  let component: Estudante;
  let fixture: ComponentFixture<Estudante>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Estudante],
    }).compileComponents();

    fixture = TestBed.createComponent(Estudante);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
