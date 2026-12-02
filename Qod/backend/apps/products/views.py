from django.db.models import Q
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import require_permission
from apps.core.api import RoleAPIView
from apps.core.errors import DomainError
from apps.core.pagination import StandardPagination
from apps.core.serializers import price_history_dict, product_dict
from .models import Product
from .serializers import ProductCreateSerializer, ProductUpdateSerializer
from .services import create_product, update_product


class ProductListCreateView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        queryset = Product.objects.all()
        public_only = request.query_params.get("published") in {"1", "true", "yes"}
        if public_only or not request.user.is_authenticated:
            queryset = queryset.filter(is_published=True, is_active=True)
        category = request.query_params.get("category")
        if category and category != "all":
            queryset = queryset.filter(category=category)
        active = request.query_params.get("active")
        if active in {"true", "1"}:
            queryset = queryset.filter(is_active=True)
        elif active in {"false", "0"}:
            queryset = queryset.filter(is_active=False)
        search = request.query_params.get("search")
        if search:
            queryset = queryset.filter(
                Q(name__icontains=search)
                | Q(tagline__icontains=search)
                | Q(category__icontains=search)
            )
        ordering = request.query_params.get("ordering", "sort_order")
        if ordering not in {"sort_order", "name", "-name", "price_cents", "-price_cents", "-created_at"}:
            ordering = "sort_order"
        paginator = StandardPagination()
        page = paginator.paginate_queryset(queryset.order_by(ordering, "name"), request, view=self)
        if page is not None:
            return paginator.get_paginated_response([product_dict(product) for product in page])
        return Response([product_dict(product) for product in queryset])

    def post(self, request):
        require_permission(request.user, "products.manage")
        serializer = ProductCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        product = create_product(
            name=data["name"],
            price_cents=data["priceCents"],
            category=data.get("category", "cakes"),
            unit=data.get("unit", "piece"),
            tagline=data.get("tagline", ""),
            description=data.get("description", ""),
            image_url=data.get("imageUrl", ""),
            prep_minutes=data.get("prepMinutes", 30),
            is_active=data.get("isActive", True),
            is_published=data.get("isPublished", True),
            is_available=data.get("isAvailable", True),
            actor=request.user,
        )
        return Response(product_dict(product), status=201)


class ProductDetailView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, product_id):
        product = Product.objects.filter(pk=product_id).first()
        if product is None or (not request.user.is_authenticated and not product.is_published):
            return Response({"detail": "Product not found."}, status=404)
        return Response(product_dict(product))


class ProductUpdateView(RoleAPIView):
    authorization = "products.manage"

    def patch(self, request, product_id):
        serializer = ProductUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        product = update_product(
            product_id=product_id,
            data=serializer.validated_data,
            actor=request.user,
        )
        return Response(product_dict(product))


class ProductPriceHistoryView(RoleAPIView):
    authorization = ["products.manage", "products.view", "reports.view"]

    def get(self, request, product_id):
        product = Product.objects.filter(pk=product_id).first()
        if product is None:
            raise DomainError("Product not found.")
        return self.paginate(request, product.price_history.all(), price_history_dict)
