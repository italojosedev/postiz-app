import { IsDefined, IsString, MaxLength } from 'class-validator';

export class BrandDocumentDto {
  @IsString()
  @IsDefined()
  @MaxLength(20000, {
    message: 'The document can have at most 20,000 characters.',
  })
  markdown: string;
}
