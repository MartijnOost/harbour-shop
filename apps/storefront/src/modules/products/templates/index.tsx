import React, { Suspense } from "react"

import VariantImageGallery from "@modules/products/components/image-gallery/variant-image-gallery"
import ProductActions from "@modules/products/components/product-actions"
import ProductOnboardingCta from "@modules/products/components/product-onboarding-cta"
import ProductTabs from "@modules/products/components/product-tabs"
import RelatedProducts from "@modules/products/components/related-products"
import ProductInfo from "@modules/products/templates/product-info"
import SkeletonRelatedProducts from "@modules/skeletons/templates/skeleton-related-products"
import { notFound } from "next/navigation"
import { HttpTypes } from "@medusajs/types"

type ProductTemplateProps = {
  product: HttpTypes.StoreProduct
  region: HttpTypes.StoreRegion
  countryCode: string
}

const getVerifiedAllergens = (product: HttpTypes.StoreProduct): string[] => {
  const metadata = product.metadata

  if (
    !metadata ||
    (metadata.allergens_verified !== true &&
      metadata.allergens_verified !== "true")
  ) {
    return []
  }

  const raw = metadata.allergens
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
    ? raw.split(",")
    : []

  return list.map((item) => String(item).trim()).filter(Boolean)
}

const AllergenSection: React.FC<{ product: HttpTypes.StoreProduct }> = ({
  product,
}) => {
  const allergens = getVerifiedAllergens(product)

  return (
    <div data-testid="product-allergens">
      <h3 className="text-base-semi mb-2">Allergens</h3>
      {allergens.length ? (
        <p className="text-small-regular">{allergens.join(", ")}</p>
      ) : (
        <p className="text-small-regular">
          Allergen information not yet checked
        </p>
      )}
    </div>
  )
}

const ProductTemplate: React.FC<ProductTemplateProps> = ({
  product,
  region,
  countryCode,
}) => {
  if (!product || !product.id) {
    return notFound()
  }

  return (
    <>
      <div
        className="content-container  flex flex-col small:flex-row small:items-start py-6 relative"
        data-testid="product-container"
      >
        <div className="flex flex-col small:sticky small:top-48 small:py-0 small:max-w-[300px] w-full py-8 gap-y-6">
          <ProductInfo product={product} />
          <ProductTabs product={product} />
          <AllergenSection product={product} />
        </div>
        <div className="block w-full relative">
          <VariantImageGallery product={product} />
        </div>
        <div className="flex flex-col small:sticky small:top-48 small:py-0 small:max-w-[300px] w-full py-8 gap-y-12">
          <ProductOnboardingCta />
          <ProductActions product={product} region={region} />
        </div>
      </div>
      <div
        className="content-container my-16 small:my-32"
        data-testid="related-products-container"
      >
        <Suspense fallback={<SkeletonRelatedProducts />}>
          <RelatedProducts product={product} countryCode={countryCode} />
        </Suspense>
      </div>
    </>
  )
}

export default ProductTemplate
