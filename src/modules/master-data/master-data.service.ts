import { NotFoundError } from "../../utils/app-error.js";
import { slugify } from "../../utils/text.js";
import { MasterDataRepository } from "./master-data.repository.js";
import { MASTER_LABELS as LABELS } from "./master-data.types.js";
import type { MasterInput, MasterQuery, MasterResource } from "./master-data.types.js";

const SLUGGED = new Set<MasterResource>(["categories", "tags", "venues"]);

export class MasterDataService {
  constructor(private readonly masterRepo: MasterDataRepository = new MasterDataRepository()) {}

  // Slug selalu mengikuti nama; slug ganda ditolak constraint unik (409).
  private withSlug(resource: MasterResource, input: MasterInput) {
    return SLUGGED.has(resource) && input.name ? { ...input, slug: slugify(input.name) } : input;
  }

  private async ensureExists(resource: MasterResource, id: bigint) {
    if (!(await this.masterRepo.findById(resource, id))) throw new NotFoundError(`${LABELS[resource]} tidak ditemukan`);
  }

  async list(resource: MasterResource, filters: MasterQuery) {
    const result = await this.masterRepo.findMany(resource, filters);
    return {
      ...result,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(result.total / filters.limit),
    };
  }

  async create(resource: MasterResource, input: MasterInput) {
    return this.masterRepo.create(resource, this.withSlug(resource, input));
  }

  async update(resource: MasterResource, id: bigint, input: MasterInput) {
    await this.ensureExists(resource, id);
    return this.masterRepo.update(resource, id, this.withSlug(resource, input));
  }

  // Data yang masih dipakai (mis. kategori punya event) ditolak FK dan dipetakan ke 409.
  async remove(resource: MasterResource, id: bigint) {
    await this.ensureExists(resource, id);
    await this.masterRepo.delete(resource, id);
  }

  async listActiveBanners() {
    return this.masterRepo.findActiveBanners();
  }
}
