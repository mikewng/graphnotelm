using graphnotelm.Infrastructure.Contracts;
using graphnotelm.Core.Models;
using graphnotelm.Core.Models.DTOs;
using graphnotelm.Core.Models.Mappers;
using graphnotelm.Core.Services.Contracts;
using graphnotelm.Core.Utils;
using graphnotelm.Infrastructure.Repository.Contracts;
using graphnotelm.Utils;

namespace graphnotelm.Core.Services
{
    public class NoteNodeService : INoteNodeService
    {
        private readonly IUnitOfWork _unitOfWork;
        private readonly INoteGraphAccessService _noteGraphAccessService;
        private readonly INoteGraphRepository _noteGraphRepository;
        private readonly INoteNodeRepository _noteNodeRepository;
        private readonly ILLMAnalysisService _llmAnalysisService;
        private readonly IImageRepository _imageRepository;
        private readonly IFlashcardRepository _flashcardRepository;
        private readonly IReviewLogRepository _reviewLogRepository;
        private readonly IGraphLayoutRepository _graphLayoutRepository;
        private readonly TimeProvider _time;

        public NoteNodeService(IUnitOfWork unitOfWork, INoteGraphAccessService noteGraphAccessService, INoteGraphRepository noteGraphRepository, INoteNodeRepository noteNodeRepository, ILLMAnalysisService llmAnalysisService, IImageRepository imageRepository, IFlashcardRepository flashcardRepository, IReviewLogRepository reviewLogRepository, IGraphLayoutRepository graphLayoutRepository, TimeProvider time)
        {
            _unitOfWork = unitOfWork;
            _noteGraphAccessService = noteGraphAccessService;
            _noteGraphRepository = noteGraphRepository;
            _noteNodeRepository = noteNodeRepository;
            _llmAnalysisService = llmAnalysisService;
            _imageRepository = imageRepository;
            _flashcardRepository = flashcardRepository;
            _reviewLogRepository = reviewLogRepository;
            _graphLayoutRepository = graphLayoutRepository;
            _time = time;
        }

        private GetNodeResponse ToResponse(NoteNode node)
        {
            var response = node.ToGetNodeResponse();
            response.Confidence = MemoryModel.Confidence(node.Metadata, _time.GetUtcNow().UtcDateTime);
            return response;
        }

        public async Task<Result<GetNodeResponse>> GetNodeByIds(Guid noteGraphId, Guid noteNodeId, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
                return Result<GetNodeResponse>.Fail(metadataResult.Error!);

            var node = await _noteNodeRepository.GetByIdAsync(noteGraphId, noteNodeId, ct);
            if (node is null)
                return Result<GetNodeResponse>.Fail("Node not found.");

            return Result<GetNodeResponse>.Ok(ToResponse(node));
        }

        public async Task<Result<GetNodeBatchResponse>> GetNodeBatchByIds(Guid noteGraphId, List<Guid> nodeIds, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
                return Result<GetNodeBatchResponse>.Fail(metadataResult.Error!);

            var nodes = new Dictionary<Guid, GetNodeResponse>();
            foreach (var nodeId in nodeIds)
            {
                var node = await _noteNodeRepository.GetByIdAsync(noteGraphId, nodeId, ct);
                if (node is not null)
                    nodes[node.Id] = ToResponse(node);
            }

            return Result<GetNodeBatchResponse>.Ok(new GetNodeBatchResponse { Nodes = nodes });
        }

        public async Task<Result<CreateNodeResponse>> CreateNodeByGraphId(CreateNodeRequest createNodeRequest, Guid noteGraphId, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
            {
                return Result<CreateNodeResponse>.Fail(metadataResult.Error!);
            }

            if (createNodeRequest.Title == string.Empty)
            {
                return Result<CreateNodeResponse>.Fail("Failed to create: Title was empty.");
            }

            NoteNode newNode = createNodeRequest.ToNoteNode(Guid.NewGuid());

            try
            {
                await _noteNodeRepository.SaveAsync(noteGraphId, newNode);
                return Result<CreateNodeResponse>.Ok(newNode.ToCreateNodeResponse());
            }
            catch
            {
                return Result<CreateNodeResponse>.Fail("Failed to create node.");
            }
        }

        public async Task<Result<EditNodeResponse>> EditNodeByIds(EditNodeRequest editNodeRequest, Guid noteGraphId, Guid noteNodeId, CancellationToken ct)
        {
            // Tag/relationship definitions live on the document; the node itself is
            // fetched individually — no need to load every node in the graph.
            var graphDataResult = await _noteGraphAccessService.GetAuthorizedGraphDataAsync(noteGraphId, ct);
            if (!graphDataResult.Success)
            {
                return Result<EditNodeResponse>.Fail(graphDataResult.Error!);
            }

            var graphData = graphDataResult.Value!;
            var existingNode = await _noteNodeRepository.GetByIdAsync(noteGraphId, noteNodeId, ct);
            if (existingNode is null)
            {
                return Result<EditNodeResponse>.Fail("Node not found in graph.");
            }

            var invalidTagIds = editNodeRequest.Tags.Where(tagId => !graphData.Tags.ContainsKey(tagId)).ToList();
            if (invalidTagIds.Any())
            {
                return Result<EditNodeResponse>.Fail($"Tag(s) not found in graph: {string.Join(", ", invalidTagIds)}");
            }

            foreach (var rel in editNodeRequest.Relationships)
            {
                if (rel.TargetNodeId == noteNodeId)
                    return Result<EditNodeResponse>.Fail("A node cannot have a relationship with itself.");
                if (!await _noteNodeRepository.ExistsAsync(noteGraphId, rel.TargetNodeId, ct))
                    return Result<EditNodeResponse>.Fail($"Target node not found: {rel.TargetNodeId}");
                if (!graphData.Relationships.ContainsKey(rel.RelationshipId))
                    return Result<EditNodeResponse>.Fail($"Relationship type not found: {rel.RelationshipId}");
            }

            editNodeRequest.ApplyTo(existingNode);

            try
            {
                await _noteNodeRepository.SaveAsync(noteGraphId, existingNode);
                return Result<EditNodeResponse>.Ok(new EditNodeResponse { NoteNodeContent = existingNode });
            }
            catch
            {
                return Result<EditNodeResponse>.Fail("Failed to update node.");
            }
        }

        public async Task<Result<DeleteNodeResponse>> DeleteNodeByIds(Guid noteGraphId, Guid noteNodeId, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
            {
                return Result<DeleteNodeResponse>.Fail(metadataResult.Error!);
            }

            if (!await _noteNodeRepository.ExistsAsync(noteGraphId, noteNodeId, ct))
            {
                return Result<DeleteNodeResponse>.Fail("Node not found in graph.");
            }

            // Only nodes that actually reference the deleted node need rewriting.
            var affectedNodes = new List<NoteNode>();
            foreach (var node in await _noteNodeRepository.GetNodesReferencingIdAsync(noteGraphId, noteNodeId, ct))
            {
                if (node.Id != noteNodeId && node.Relationships.RemoveAll(r => r.TargetNodeId == noteNodeId) > 0)
                    affectedNodes.Add(node);
            }

            try
            {
                await _noteNodeRepository.DeleteAsync(noteGraphId, noteNodeId);
                if (affectedNodes.Count > 0)
                    await _noteNodeRepository.SaveManyAsync(noteGraphId, affectedNodes);
            }
            catch
            {
                return Result<DeleteNodeResponse>.Fail("Failed to delete node.");
            }

            // Best-effort: the node is already gone, and a leftover image is only wasted
            // disk space, so an image cleanup failure must not report the delete as failed.
            try
            {
                await _imageRepository.DeleteByNodeAsync(noteGraphId, noteNodeId, ct);
            }
            catch { }

            // Same for flashcards and review history: leftovers are never shown, since every
            // reader starts from the graph's nodes.
            try
            {
                await _flashcardRepository.DeleteByNodeAsync(noteGraphId, noteNodeId, ct);
                await _reviewLogRepository.DeleteByNodeAsync(noteGraphId, noteNodeId, ct);
            }
            catch { }

            // Its saved graph position, likewise.
            try
            {
                await _graphLayoutRepository.DeleteByNodeAsync(noteGraphId, noteNodeId, ct);
            }
            catch { }

            return Result<DeleteNodeResponse>.Ok(new DeleteNodeResponse { Id = noteNodeId, IsDeleted = true });
        }

        public async Task<Result<SaveNodeContentResponse>> SaveNodeContentAsync(SaveNodeContentRequest saveNodeContentRequest, Guid noteGraphId, Guid noteNodeId, CancellationToken ct)
        {
            // Autosave hot path: auth check + single-node fetch, never the whole graph.
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
            {
                return Result<SaveNodeContentResponse>.Fail(metadataResult.Error!);
            }

            var existingNode = await _noteNodeRepository.GetByIdAsync(noteGraphId, noteNodeId, ct);
            if (existingNode is null)
            {
                return Result<SaveNodeContentResponse>.Fail("Node not found in graph.");
            }

            if (saveNodeContentRequest.Title == string.Empty)
                return Result<SaveNodeContentResponse>.Fail("Title cannot be empty.");

            saveNodeContentRequest.ApplyTo(existingNode);

            try
            {
                await _noteNodeRepository.SaveAsync(noteGraphId, existingNode);
                return Result<SaveNodeContentResponse>.Ok(new SaveNodeContentResponse { IsSuccess = true });
            }
            catch
            {
                return Result<SaveNodeContentResponse>.Fail("Failed to save node content.");
            }
        }

        public async Task<Result<CreateNodeResponse>> CreateNodeFromPastedContent(CreateNotePastedRequest createNotePastedRequest, Guid noteGraphId, CancellationToken ct)
        {
            if (string.IsNullOrWhiteSpace(createNotePastedRequest.PastedContent))
                return Result<CreateNodeResponse>.Fail("Pasted content was empty.");

            var extractResult = await _llmAnalysisService.ExtractNodeFromPasteAsync(noteGraphId, createNotePastedRequest.PastedContent, ct);
            if (!extractResult.Success || extractResult.Value == null)
                return Result<CreateNodeResponse>.Fail(extractResult.Error!);

            var extracted = extractResult.Value;
            var newNode = new NoteNode
            {
                Id = Guid.NewGuid(),
                Title = extracted.Title,
                Note = extracted.Note,
                Tags = extracted.Tags,
                Relationships = extracted.Relationships
            };

            try
            {
                await _noteNodeRepository.SaveAsync(noteGraphId, newNode);
                return Result<CreateNodeResponse>.Ok(new CreateNodeResponse { Id = newNode.Id, Title = newNode.Title });
            }
            catch
            {
                return Result<CreateNodeResponse>.Fail("Failed to save extracted node.");
            }
        }

        public async Task<Result<SearchNodesResponse>> SearchNodesByContent(Guid noteGraphId, string query, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
                return Result<SearchNodesResponse>.Fail(metadataResult.Error!);

            var nodes = await _noteNodeRepository.SearchAsync(noteGraphId, query, ct);
            var results = nodes.Select(n =>
            {
                var matchedTitle = n.Title.Contains(query, StringComparison.OrdinalIgnoreCase);
                var matchedNote = n.Note.Contains(query, StringComparison.OrdinalIgnoreCase);
                var snippet = matchedNote ? BuildSnippet(n.Note, query) : n.Title;
                return n.ToNodeSearchResult(snippet, matchedTitle, matchedNote);
            }).ToList();

            return Result<SearchNodesResponse>.Ok(new SearchNodesResponse { Results = results });
        }

        public async Task<Result<GetPinnedNodesResponse>> GetPinnedNodes(Guid noteGraphId, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
                return Result<GetPinnedNodesResponse>.Fail(metadataResult.Error!);

            var nodes = await _noteNodeRepository.GetAllByGraphIdAsync(noteGraphId, ct);
            var pinned = nodes
                .Where(n => n.Metadata.IsPinned)
                .Select(n => n.ToPinnedNodeResult())
                .ToList();

            return Result<GetPinnedNodesResponse>.Ok(new GetPinnedNodesResponse { Nodes = pinned });
        }

        public async Task<Result<SetPinnedResponse>> SetNodePinned(Guid noteGraphId, Guid noteNodeId, bool isPinned, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
                return Result<SetPinnedResponse>.Fail(metadataResult.Error!);

            var node = await _noteNodeRepository.GetByIdAsync(noteGraphId, noteNodeId, ct);
            if (node is null)
                return Result<SetPinnedResponse>.Fail("Node not found.");

            node.Metadata.IsPinned = isPinned;

            try
            {
                await _noteNodeRepository.SaveAsync(noteGraphId, node);
                return Result<SetPinnedResponse>.Ok(new SetPinnedResponse { NodeId = noteNodeId, IsPinned = isPinned });
            }
            catch
            {
                return Result<SetPinnedResponse>.Fail("Failed to update pin status.");
            }
        }

        public async Task<Result<SetPinnedManyResponse>> SetNodesPinned(SetPinnedManyRequest request, Guid noteGraphId, bool isPinned, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
                return Result<SetPinnedManyResponse>.Fail(metadataResult.Error!);

            var nodes = await _noteNodeRepository.GetAllByGraphIdAsync(noteGraphId, ct);
            var nodesById = nodes.ToDictionary(n => n.Id);

            var response = new SetPinnedManyResponse { IsPinned = isPinned };
            var updatedNodes = new List<NoteNode>();

            foreach (var nodeId in request.NodeIds)
            {
                if (!nodesById.TryGetValue(nodeId, out var node) || node.Metadata.IsPinned == isPinned)
                {
                    response.SkippedNodeIds.Add(nodeId);
                    continue;
                }

                node.Metadata.IsPinned = isPinned;
                updatedNodes.Add(node);
                response.UpdatedNodeIds.Add(nodeId);
            }

            try
            {
                if (updatedNodes.Count > 0)
                    await _noteNodeRepository.SaveManyAsync(noteGraphId, updatedNodes);

                return Result<SetPinnedManyResponse>.Ok(response);
            }
            catch
            {
                return Result<SetPinnedManyResponse>.Fail("Failed to update pin status.");
            }
        }

        public async Task<Result<UploadImageResponse>> UploadImageAsync(UploadImageRequest uploadImageRequest, Guid noteGraphId, Guid noteNodeId, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
                return Result<UploadImageResponse>.Fail(metadataResult.Error!);

            if (!await _noteNodeRepository.ExistsAsync(noteGraphId, noteNodeId, ct))
                return Result<UploadImageResponse>.Fail("Node not found in graph.");

            // Size and format checks need to rewind; form uploads are already seekable.
            var content = uploadImageRequest.Content;
            if (!content.CanSeek)
            {
                var buffered = new MemoryStream();
                await content.CopyToAsync(buffered, ct);
                buffered.Position = 0;
                content = buffered;
            }

            var sizeBytes = content.Length - content.Position;
            if (sizeBytes <= 0)
                return Result<UploadImageResponse>.Fail("Image was empty.");
            if (sizeBytes > ImageFormats.MaxUploadBytes)
                return Result<UploadImageResponse>.Fail($"Image exceeds the {ImageFormats.MaxUploadBytes / (1024 * 1024)} MB limit.");

            var start = content.Position;
            var header = new byte[ImageFormats.HeaderLength];
            var headerLength = await content.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false, ct);
            content.Position = start;

            var format = ImageFormats.Detect(header.AsSpan(0, headerLength));
            if (format is null)
                return Result<UploadImageResponse>.Fail("Unsupported image type. Use PNG, JPEG, GIF, or WebP.");

            var image = uploadImageRequest.ToNoteImage(Guid.NewGuid(), noteGraphId, noteNodeId, format, sizeBytes);

            try
            {
                await _imageRepository.SaveAsync(image, content, ct);
                return Result<UploadImageResponse>.Ok(image.ToUploadImageResponse());
            }
            catch
            {
                return Result<UploadImageResponse>.Fail("Failed to save image.");
            }
        }

        // No graph access check: <img> tags cannot send the bearer token, so images are
        // addressed by their unguessable id. Local mode only listens on localhost.
        public async Task<Result<GetImageResponse>> GetImageAsync(Guid imageId, CancellationToken ct)
        {
            var image = await _imageRepository.GetByIdAsync(imageId, ct);
            if (image is null)
                return Result<GetImageResponse>.Fail("Image not found.");

            var content = await _imageRepository.OpenReadAsync(image, ct);
            if (content is null)
                return Result<GetImageResponse>.Fail("Image not found.");

            return Result<GetImageResponse>.Ok(new GetImageResponse { Content = content, ContentType = image.ContentType });
        }

        private static string BuildSnippet(string text, string query, int halfWindow = 80)
        {
            var idx = text.IndexOf(query, StringComparison.OrdinalIgnoreCase);
            if (idx < 0)
                return text.Length <= halfWindow * 2 ? text : text[..(halfWindow * 2)] + "...";

            var start = Math.Max(0, idx - halfWindow);
            var end = Math.Min(text.Length, idx + query.Length + halfWindow);
            var snippet = text[start..end];
            if (start > 0) snippet = "..." + snippet;
            if (end < text.Length) snippet += "...";
            return snippet;
        }

        public async Task<Result<EditNodeMetadataResponse>> EditNodeMetadataByIds(EditNodeMetadataRequest editNodeMetadataRequest, Guid noteGraphId, Guid noteNodeId, CancellationToken ct)
        {
            var metadataResult = await _noteGraphAccessService.GetAuthorizedMetadataAsync(noteGraphId, ct);
            if (!metadataResult.Success)
            {
                return Result<EditNodeMetadataResponse>.Fail(metadataResult.Error!);
            }

            var existingNode = await _noteNodeRepository.GetByIdAsync(noteGraphId, noteNodeId, ct);
            if (existingNode is null)
            {
                return Result<EditNodeMetadataResponse>.Fail("Node not found in graph.");
            }

            editNodeMetadataRequest.ApplyTo(existingNode.Metadata);

            try
            {
                await _noteNodeRepository.SaveAsync(noteGraphId, existingNode);
                var response = existingNode.ToEditNodeMetadataResponse();
                response.Confidence = MemoryModel.Confidence(existingNode.Metadata, _time.GetUtcNow().UtcDateTime);
                return Result<EditNodeMetadataResponse>.Ok(response);
            }
            catch
            {
                return Result<EditNodeMetadataResponse>.Fail("Failed to update node metadata.");
            }
        }
    }
}
